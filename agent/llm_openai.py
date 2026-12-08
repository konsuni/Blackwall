"""Gemini ба Groq дээрх агентын loop (хоёулаа OpenAI-compatible /chat/completions API).

agent.py-тэй ижил prompt, хэрэгсэл, guardrails ашиглана — зөвхөн LLM дуудлага өөр.
Нэмэлт сан шаардлагагүй (httpx).

  AGENT_PROVIDER=gemini  ->  GEMINI_API_KEY  (https://aistudio.google.com/apikey)
  AGENT_PROVIDER=groq    ->  GROQ_API_KEY    (https://console.groq.com/keys)

Урсгал (llm_ollama.py-тэй ижил хоёр шатлал):
  1. Хэрэгсэлтэй loop: загвар tool_calls буцаасаар байвал ажиллуулж үр дүнг буцаана.
  2. Загвар хэрэгсэл дуудахаа болимогц — хариу нь аль хэдийн зөв JSON бол шууд хэрэглэнэ,
     үгүй бол response_format=JSON schema-тай эцсийн нэг дуудлага хийнэ.
"""

from __future__ import annotations

import json
import logging
import re
import time
from dataclasses import dataclass
from typing import Any

import httpx
from pydantic import ValidationError

import config
from guardrails import fallback_verdict
from schemas import Alert, Verdict
from tools import TOOL_DEFINITIONS, execute_tool

log = logging.getLogger("agent.openai")

FINAL_INSTRUCTION = (
    "Investigation finished. Re-check the benign-vs-malicious and confidence guidance in the system "
    "prompt, then output ONLY the final verdict as a JSON object with the keys: verdict, confidence "
    "(0.0-1.0), mitre_technique, summary, reasoning (2-4 short items), proposed_actions. "
    f"Write summary and reasoning in {config.OUTPUT_LANGUAGE}."
)


@dataclass(frozen=True)
class Provider:
    name: str
    base_url: str
    api_key: str
    model: str


def current_provider() -> Provider:
    if config.PROVIDER == "groq":
        return Provider("Groq", config.GROQ_BASE_URL, config.GROQ_API_KEY, config.GROQ_MODEL)
    return Provider("Gemini", config.GEMINI_BASE_URL, config.GEMINI_API_KEY, config.GEMINI_MODEL)


_ECHO_FIELDS = ("role", "content", "tool_calls", "extra_content")

# Түр зуурын алдаа: rate limit ба сервер ачаалалтай (Gemini үнэгүй хувилбар дээр 503 олонтаа гардаг).
_RETRY_STATUSES = {429, 500, 502, 503, 504}


def _retry_wait(r: httpx.Response, attempt: int) -> float:
    """Хэдэн секунд хүлээх вэ: Retry-After толгой -> Gemini-ийн "retryDelay": "30s" -> 2, 4, 8..."""
    try:
        return float(r.headers["retry-after"])
    except (KeyError, ValueError):
        pass
    m = re.search(r'"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"', r.text)
    if m:
        return float(m.group(1))
    return 2.0 * (2 ** attempt)


def _openai_tools() -> list[dict[str, Any]]:
    """Anthropic хэлбэрийн tool тодорхойлолтыг OpenAI (function) хэлбэрт хөрвүүлнэ."""
    return [
        {
            "type": "function",
            "function": {"name": t["name"], "description": t["description"], "parameters": t["input_schema"]},
        }
        for t in TOOL_DEFINITIONS
    ]


def _parse_args(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    try:
        args = json.loads(raw or "{}")
    except json.JSONDecodeError:
        return {}
    return args if isinstance(args, dict) else {}


def run_agent_openai(alert: Alert, http: httpx.Client | None = None, provider: Provider | None = None) -> Verdict:
    # Дугуй import-оос зайлсхийхийн тулд энд import хийнэ.
    from agent import (
        SYSTEM_PROMPT, TOOL_LIMIT_RESULT, VERDICT_OUTPUT_SCHEMA, _LLMVerdict,
        budget_exhausted, build_user_prompt, finalize_verdict, log_triage,
    )

    p = provider or current_provider()
    start = time.time()
    tool_calls = 0
    tokens = {"in": 0, "out": 0}
    own_client = http is None
    http = http or httpx.Client(timeout=config.REQUEST_TIMEOUT)

    def post(body: dict[str, Any]) -> dict[str, Any]:
        """Нэг дуудлага. 429 (rate limit) болон 5xx (сервер ачаалалтай) үед хугацааны төсөв дотор
        дахин оролдоно: Retry-After / Gemini-ийн retryDelay-ийг хүндэтгэнэ, үгүй бол 2, 4, 8... сек."""
        for attempt in range(config.RATE_LIMIT_RETRIES + 1):
            r = http.post(
                f"{p.base_url}/chat/completions",
                json=body,
                headers={"Authorization": f"Bearer {p.api_key}"},
            )
            if r.status_code in _RETRY_STATUSES and attempt < config.RATE_LIMIT_RETRIES:
                wait = _retry_wait(r, attempt)
                remaining = config.TIME_BUDGET - (time.time() - start)
                if wait <= remaining:
                    log.warning("%s алдаа %s, %.1f сек хүлээгээд дахин оролдоно (%d/%d).",
                                p.name, r.status_code, wait, attempt + 1, config.RATE_LIMIT_RETRIES)
                    time.sleep(wait)
                    continue
            r.raise_for_status()
            data = r.json()
            usage = data.get("usage") or {}
            tokens["in"] += usage.get("prompt_tokens", 0) or 0
            tokens["out"] += usage.get("completion_tokens", 0) or 0
            return data
        raise AssertionError("unreachable")

    def chat(messages: list[dict[str, Any]], *, tools: bool, json_format: dict | None = None) -> dict[str, Any]:
        body: dict[str, Any] = {"model": p.model, "messages": messages, "temperature": config.TEMPERATURE}
        if config.REASONING_EFFORT:
            body["reasoning_effort"] = config.REASONING_EFFORT
        if tools:
            body["tools"] = _openai_tools()
        if json_format is not None:
            body["response_format"] = json_format
        return post(body)["choices"][0]["message"]

    def final_json(messages: list[dict[str, Any]]) -> str:
        """JSON schema горимоор эцсийн хариу; schema дэмжихгүй бол (400) json_object руу буурна."""
        schema_fmt = {"type": "json_schema",
                      "json_schema": {"name": "verdict", "schema": VERDICT_OUTPUT_SCHEMA}}
        try:
            return chat(messages, tools=False, json_format=schema_fmt).get("content") or ""
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code != 400:
                raise
            log.warning("%s json_schema-г хүлээж авсангүй, json_object-оор дахин оролдоно.", p.name)
            return chat(messages, tools=False, json_format={"type": "json_object"}).get("content") or ""

    def done(v: Verdict) -> Verdict:
        v.tool_calls = tool_calls
        v.duration_ms = int((time.time() - start) * 1000)
        v.model = p.model
        v.input_tokens, v.output_tokens = tokens["in"], tokens["out"]
        log_triage(v)
        return v

    messages: list[dict[str, Any]] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": build_user_prompt(alert)},
    ]

    try:
        if not p.api_key:
            return done(fallback_verdict(alert, f"{p.name} API key тохируулаагүй байна (.env).", tool_calls))

        last_content = ""
        for _turn in range(config.MAX_TURNS):
            if budget_exhausted(tool_calls, start):
                break  # tool/хугацааны хязгаарт хүрсэн — шууд эцсийн дүгнэлт рүү
            msg = chat(messages, tools=True)
            # Зөвхөн API хүлээж авдаг талбаруудыг буцааж нэмнэ. extra_content нь Gemini-ийн
            # thought signature; Groq-ийн "reasoning" талбарыг буцааж илгээвэл алдаа өгч болзошгүй.
            messages.append({k: msg[k] for k in _ECHO_FIELDS if msg.get(k) is not None})
            calls = msg.get("tool_calls") or []
            if not calls:
                last_content = msg.get("content") or ""
                break
            for call in calls:
                fn = call.get("function", {})
                name = fn.get("name", "")
                if tool_calls >= config.MAX_TOOL_CALLS:
                    output = TOOL_LIMIT_RESULT  # tool_call бүрд хариу буцаах ёстой — ажиллуулалгүй алгасна
                else:
                    tool_calls += 1
                    args = _parse_args(fn.get("arguments"))
                    output, is_error = execute_tool(name, args, alert)
                    log.info("tool %s(%s) -> error=%s", name, args, is_error)
                messages.append({"role": "tool", "tool_call_id": call.get("id", ""), "name": name, "content": output})
        else:
            return done(fallback_verdict(alert, f"Агент {config.MAX_TURNS} алхамд дүгнэлтэд хүрсэнгүй.", tool_calls))

        # Загвар хэрэгсэлгүйгээр шууд зөв JSON буцаасан бол нэмэлт дуудлага хийхгүй (хурд, токен хэмнэнэ).
        if last_content:
            try:
                return done(finalize_verdict(_LLMVerdict.model_validate(json.loads(last_content)), alert))
            except (json.JSONDecodeError, ValidationError):
                pass

        # Эцсийн дүгнэлт — JSON schema-аар хязгаарлагдсан. Буруу JSON бол нэг удаа дахин оролдоно.
        messages.append({"role": "user", "content": FINAL_INSTRUCTION})
        for attempt in range(2):
            final = final_json(messages)
            try:
                return done(finalize_verdict(_LLMVerdict.model_validate(json.loads(final)), alert))
            except (json.JSONDecodeError, ValidationError):
                if attempt == 1:
                    raise
                log.warning("Эцсийн JSON буруу, дахин оролдож байна.")

    except (json.JSONDecodeError, ValidationError) as exc:
        log.warning("Буруу форматтай хариу: %s", exc)
        return done(fallback_verdict(alert, f"Загварын хариу схемд таарсангүй: {type(exc).__name__}", tool_calls))
    except httpx.HTTPStatusError as exc:
        code = exc.response.status_code
        log.error("%s API алдаа %s: %s", p.name, code, exc.response.text[:300])
        hint = " Rate limit хэтэрсэн." if code == 429 else " API key/загварын нэрээ шалгана уу." if code in (400, 401, 403, 404) else ""
        return done(fallback_verdict(alert, f"{p.name} API алдаа ({code}).{hint}", tool_calls))
    except httpx.HTTPError as exc:
        log.error("%s холболтын алдаа: %s", p.name, exc)
        return done(fallback_verdict(alert, f"{p.name} API-тай холбогдож чадсангүй (timeout/сүлжээ).", tool_calls))
    except (KeyError, IndexError, TypeError) as exc:
        log.error("%s хариуны бүтэц таарахгүй: %s", p.name, exc)
        return done(fallback_verdict(alert, f"{p.name} API-ийн хариу ойлгомжгүй байна.", tool_calls))
    finally:
        if own_client:
            http.close()
