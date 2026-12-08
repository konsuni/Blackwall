"""Gemini/Groq (OpenAI-compatible) loop-ийг хуурамч HTTP сервероор шалгана (API дуудахгүй)."""

import json

import httpx

import config
from llm_openai import Provider, run_agent_openai

PROVIDER = Provider("Groq", "https://api.test/v1", "test-key", "test-model")

FINAL = {
    "verdict": "true_positive", "confidence": 0.9, "mitre_technique": "T1059.001",
    "summary": "Сэжигтэй PowerShell.", "reasoning": ["IEX илэрсэн."],
    "proposed_actions": [{"type": "isolate_host", "target": "win-victim-01"},
                         {"type": "kill_process", "target": "evil.exe"}],
}


def _client(replies, seen):
    replies = list(replies)

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append({"url": str(request.url), "auth": request.headers.get("authorization"),
                     "body": json.loads(request.content)})
        return replies.pop(0)

    return httpx.Client(transport=httpx.MockTransport(handler))


def _msg(content=None, tool_calls=None, usage=(100, 20), **extra):
    m = {"role": "assistant", "content": content, **extra}
    if tool_calls:
        m["tool_calls"] = tool_calls
    return httpx.Response(200, json={"choices": [{"message": m}],
                                     "usage": {"prompt_tokens": usage[0], "completion_tokens": usage[1]}})


def _call(name, args, cid="call_1"):
    return {"id": cid, "type": "function", "function": {"name": name, "arguments": json.dumps(args)}}


def test_tool_loop_then_structured_final(sample_alert):
    seen = []
    http = _client([
        _msg(tool_calls=[_call("analyze_command_line", {"cmdline": sample_alert.process.cmdline})],
             reasoning="internal thoughts", extra_content={"google": {"thought_signature": "sig"}}),
        _msg("Шинжилгээ дууслаа."),
        _msg(json.dumps(FINAL, ensure_ascii=False)),
    ], seen)
    v = run_agent_openai(sample_alert, http=http, provider=PROVIDER)

    assert v.verdict == "true_positive" and v.tool_calls == 1
    assert [a.target for a in v.proposed_actions] == ["win-victim-01"]  # "evil.exe" alert-д байхгүй
    assert v.model == "test-model" and (v.input_tokens, v.output_tokens) == (300, 60)

    first, second, third = (s["body"] for s in seen)
    assert seen[0]["url"] == "https://api.test/v1/chat/completions" and seen[0]["auth"] == "Bearer test-key"
    assert first["temperature"] == 0 and first["tools"] and "response_format" not in first
    echoed = second["messages"][2]
    assert "reasoning" not in echoed and echoed["extra_content"]["google"]["thought_signature"] == "sig"
    tool_msg = second["messages"][3]
    assert tool_msg["role"] == "tool" and tool_msg["tool_call_id"] == "call_1" and "IEX" in tool_msg["content"]
    assert third["response_format"]["type"] == "json_schema" and "tools" not in third


def test_direct_json_answer_skips_final_call(sample_alert):
    seen = []
    http = _client([_msg(json.dumps(FINAL))], seen)
    v = run_agent_openai(sample_alert, http=http, provider=PROVIDER)
    assert v.verdict == "true_positive" and len(seen) == 1


def test_json_schema_rejected_falls_back_to_json_object(sample_alert):
    seen = []
    http = _client([_msg("done"), httpx.Response(400, json={"error": "unsupported"}), _msg(json.dumps(FINAL))], seen)
    v = run_agent_openai(sample_alert, http=http, provider=PROVIDER)
    assert v.verdict == "true_positive"
    assert seen[2]["body"]["response_format"] == {"type": "json_object"}


def test_rate_limit_retries(sample_alert):
    seen = []
    http = _client([httpx.Response(429, headers={"retry-after": "0"}), _msg(json.dumps(FINAL))], seen)
    assert run_agent_openai(sample_alert, http=http, provider=PROVIDER).verdict == "true_positive"
    assert len(seen) == 2


def test_tool_limit_skips_extra_calls(sample_alert, monkeypatch):
    monkeypatch.setattr(config, "MAX_TOOL_CALLS", 1)
    seen = []
    calls = [_call("get_mitre_technique", {"technique_id": "T1059.001"}, "a"),
             _call("get_mitre_technique", {"technique_id": "T1059.001"}, "b")]
    http = _client([_msg(tool_calls=calls), _msg(json.dumps(FINAL))], seen)
    v = run_agent_openai(sample_alert, http=http, provider=PROVIDER)
    assert v.tool_calls == 1
    # Хязгаарт хүрсэн тул 2 дахь дуудлага tool-гүй эцсийн JSON дуудлага байна.
    assert "tools" not in seen[1]["body"] and "skipped" in seen[1]["body"]["messages"][4]["content"]


def test_missing_key_falls_back(sample_alert):
    v = run_agent_openai(sample_alert, http=_client([], []), provider=Provider("Gemini", "x", "", "m"))
    assert v.verdict == "needs_human" and "API key" in v.reasoning[0]


def test_auth_error_falls_back(sample_alert):
    http = _client([httpx.Response(401, json={"error": "bad key"})], [])
    v = run_agent_openai(sample_alert, http=http, provider=PROVIDER)
    assert v.verdict == "needs_human" and "401" in v.reasoning[0]


def test_bad_json_falls_back(sample_alert):
    http = _client([_msg("done"), _msg("{not json"), _msg("{still not json")], [])
    assert run_agent_openai(sample_alert, http=http, provider=PROVIDER).verdict == "needs_human"


def test_run_agent_dispatches_and_accepts_dict(sample_alert, monkeypatch):
    import agent
    import llm_openai

    got = {}
    monkeypatch.setattr(config, "PROVIDER", "gemini")
    monkeypatch.setattr(llm_openai, "run_agent_openai", lambda a: got.setdefault("alert", a) and "ok")
    assert agent.run_agent(sample_alert.model_dump(mode="json")) == "ok"
    assert got["alert"].alert_id == sample_alert.alert_id


def test_triage_entry_point_stub(sample_alert, monkeypatch):
    import agent

    monkeypatch.setattr(config, "AGENT_MODE", "stub")
    v = agent.triage(sample_alert.model_dump(mode="json"))
    assert v.alert_id == sample_alert.alert_id and v.summary.startswith("[STUB]")


def test_active_model_per_provider(monkeypatch):
    for provider, attr in (("gemini", "GEMINI_MODEL"), ("groq", "GROQ_MODEL"), ("ollama", "OLLAMA_MODEL")):
        monkeypatch.setattr(config, "PROVIDER", provider)
        assert config.active_model() == getattr(config, attr)


def test_server_overload_503_retries(sample_alert, monkeypatch):
    import llm_openai

    waits = []
    monkeypatch.setattr(llm_openai.time, "sleep", waits.append)
    seen = []
    http = _client([httpx.Response(503, json={"error": "overloaded"}),
                    httpx.Response(503, json={"error": "overloaded"}),
                    _msg(json.dumps(FINAL))], seen)
    assert run_agent_openai(sample_alert, http=http, provider=PROVIDER).verdict == "true_positive"
    assert waits == [2.0, 4.0]  # 2, 4, 8... сек


def test_gemini_retry_delay_is_respected(sample_alert, monkeypatch):
    import llm_openai

    waits = []
    monkeypatch.setattr(llm_openai.time, "sleep", waits.append)
    body = '[{"error": {"code": 429, "details": [{"@type": "RetryInfo", "retryDelay": "7s"}]}}]'
    http = _client([httpx.Response(429, text=body), _msg(json.dumps(FINAL))], [])
    assert run_agent_openai(sample_alert, http=http, provider=PROVIDER).verdict == "true_positive"
    assert waits == [7.0]


def test_retry_wait_longer_than_budget_gives_up(sample_alert, monkeypatch):
    monkeypatch.setattr(config, "TIME_BUDGET", 5)
    http = _client([httpx.Response(429, headers={"retry-after": "30"})], [])
    v = run_agent_openai(sample_alert, http=http, provider=PROVIDER)
    assert v.verdict == "needs_human" and "429" in v.reasoning[0]
