"""Ollama (локал, үнэгүй LLM) дээрх агентын loop.

agent.py-тэй ижил prompt, хэрэгсэл, guardrails ашиглана — зөвхөн LLM дуудлага өөр.
Ollama суулгах: https://ollama.com  ->  `ollama pull qwen2.5:7b`

Урсгал:
  1. Хэрэгсэлтэй loop: загвар tool_calls буцаасаар байвал ажиллуулж үр дүнг буцаана.
  2. Загвар хэрэгсэл дуудахаа болимогц — format=JSON schema-тай эцсийн нэг дуудлага
     хийж, схемд таарсан дүгнэлт авна (жижиг загварууд tools + format-ийг зэрэг
     сайн зохицуулдаггүй тул хоёр шатлалтай).
"""

from __future__ import annotations

import json
import logging
import time
from typing import Any

import httpx
from pydantic import ValidationError

import config
from guardrails import fallback_verdict
from schemas import Alert, Verdict
from tools import TOOL_DEFINITIONS, execute_tool

log = logging.getLogger("agent.ollama")

FINAL_INSTRUCTION = (
    "Investigation finished. Re-check the benign-vs-malicious and confidence guidance in the system "
    "prompt, then output ONLY the final verdict as JSON matching the schema: verdict, confidence "
    "(0.0-1.0), mitre_technique, summary, reasoning (2-4 short items), proposed_actions. "
    f"Write summary and reasoning in {config.OUTPUT_LANGUAGE}."
)


def _ollama_tools() -> list[dict[str, Any]]:
    """Anthropic хэлбэрийн tool тодорхойлолтыг Ollama (function) хэлбэрт хөрвүүлнэ."""
    return [
        {
            "type": "function",
            "function": {"name": t["name"], "description": t["description"], "parameters": t["input_schema"]},
        }
        for t in TOOL_DEFINITIONS
    ]


def _chat(http: httpx.Client, messages: list[dict[str, Any]], *, tools: bool, schema: dict | None = None) -> dict:
    body: dict[str, Any] = {
        "model": config.OLLAMA_MODEL,
        "messages": messages,
        "stream": False,
        "options": {
            "temperature": 0,  # багшийн шаардлага: санамсаргүй байдлыг хаах
            "num_ctx": config.OLLAMA_NUM_CTX,
            "num_predict": config.OLLAMA_NUM_PREDICT,  # эцэслэлгүй давталтаас хамгаална
            "repeat_penalty": 1.15,
        },
        "keep_alive": "30m",  # загварыг санах ойд байлгаж дараагийн alert-ийг хурдан болгоно
    }
    if tools:
        body["tools"] = _ollama_tools()
    if schema is not None:
        body["format"] = schema
    r = http.post(f"{config.OLLAMA_URL}/api/chat", json=body)
    r.raise_for_status()
    return r.json()


def run_agent_ollama(alert: Alert, http: httpx.Client | None = None) -> Verdict:
    # Дугуй import-оос зайлсхийхийн тулд энд import хийнэ.
    from agent import (
        SYSTEM_PROMPT, TOOL_LIMIT_RESULT, VERDICT_OUTPUT_SCHEMA, _LLMVerdict,
        budget_exhausted, build_user_prompt, finalize_verdict, log_triage,
    )

    start = time.time()
    tool_calls = 0
    tokens = {"in": 0, "out": 0}
    own_client = http is None
    http = http or httpx.Client(timeout=config.OLLAMA_TIMEOUT)

    def chat(*args: Any, **kwargs: Any) -> dict:
        data = _chat(http, *args, **kwargs)
        tokens["in"] += data.get("prompt_eval_count", 0) or 0
        tokens["out"] += data.get("eval_count", 0) or 0
        return data

    def done(v: Verdict) -> Verdict:
        v.tool_calls = tool_calls
        v.duration_ms = int((time.time() - start) * 1000)
        v.model = config.OLLAMA_MODEL
        v.input_tokens, v.output_tokens = tokens["in"], tokens["out"]
        log_triage(v)
        return v

    messages: list[dict[str, Any]] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": build_user_prompt(alert)},
    ]

    try:
        for _turn in range(config.MAX_TURNS):
            if budget_exhausted(tool_calls, start):
                break  # tool/хугацааны хязгаарт хүрсэн — шууд эцсийн дүгнэлт рүү
            msg = chat(messages, tools=True)["message"]
            messages.append(msg)
            calls = msg.get("tool_calls") or []
            if not calls:
                break
            for call in calls:
                if tool_calls >= config.MAX_TOOL_CALLS:
                    messages.append({"role": "tool", "tool_name": call.get("function", {}).get("name", ""),
                                     "content": TOOL_LIMIT_RESULT})
                    continue
                fn = call.get("function", {})
                name = fn.get("name", "")
                args = fn.get("arguments") or {}
                if isinstance(args, str):  # зарим загвар string болгож буцаадаг
                    try:
                        args = json.loads(args)
                    except json.JSONDecodeError:
                        args = {}
                # Жижиг загварууд {"cmdline": {"cmdline": "..."}} гэж давхар боох нь бий — задлана.
                args = {k: (v[k] if isinstance(v, dict) and set(v) == {k} else v) for k, v in args.items()}
                tool_calls += 1
                output, is_error = execute_tool(name, args, alert)
                log.info("tool %s(%s) -> error=%s", name, args, is_error)
                messages.append({"role": "tool", "tool_name": name, "content": output})
        else:
            return done(fallback_verdict(alert, f"Агент {config.MAX_TURNS} алхамд дүгнэлтэд хүрсэнгүй.", tool_calls))

        # Эцсийн дүгнэлт — JSON schema-аар хязгаарлагдсан.
        messages.append({"role": "user", "content": FINAL_INSTRUCTION})
        # Хариу тасарсан/буруу JSON бол нэг удаа дахин оролдоно.
        for attempt in range(2):
            final = chat(messages, tools=False, schema=VERDICT_OUTPUT_SCHEMA)["message"]["content"]
            try:
                llm = _LLMVerdict.model_validate(json.loads(final))
                return done(finalize_verdict(llm, alert))
            except (json.JSONDecodeError, ValidationError):
                if attempt == 1:
                    raise
                log.warning("Эцсийн JSON буруу, дахин оролдож байна.")

    except (json.JSONDecodeError, ValidationError) as exc:
        log.warning("Буруу форматтай хариу: %s", exc)
        return done(fallback_verdict(alert, f"Загварын хариу схемд таарсангүй: {type(exc).__name__}", tool_calls))
    except httpx.HTTPStatusError as exc:
        log.error("Ollama алдаа %s: %s", exc.response.status_code, exc.response.text[:300])
        return done(fallback_verdict(alert, f"Ollama алдаа ({exc.response.status_code}). Загвар татсан эсэхээ шалга.", tool_calls))
    except httpx.HTTPError as exc:
        log.error("Ollama холболтын алдаа: %s", exc)
        return done(fallback_verdict(alert, "Ollama-тай холбогдож чадсангүй (ажиллаж байгаа эсэхийг шалга).", tool_calls))
    finally:
        if own_client:
            http.close()
