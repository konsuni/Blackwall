"""Ollama loop-ийг хуурамч HTTP сервероор шалгана (Ollama суулгах шаардлагагүй)."""

import json

import httpx

from llm_ollama import run_agent_ollama


def _client(replies, seen):
    replies = list(replies)

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(json.loads(request.content))
        return replies.pop(0)

    return httpx.Client(transport=httpx.MockTransport(handler))


def _msg(content="", tool_calls=None):
    m = {"role": "assistant", "content": content}
    if tool_calls:
        m["tool_calls"] = tool_calls
    return httpx.Response(200, json={"message": m, "done": True})


FINAL = {
    "verdict": "true_positive", "confidence": 0.9, "mitre_technique": "T1059.001",
    "summary": "Сэжигтэй PowerShell.", "reasoning": ["IEX илэрсэн."],
    "proposed_actions": [{"type": "isolate_host", "target": "win-victim-01"},
                         {"type": "disable_user", "target": "admin"}],
}


def test_ollama_tool_loop_then_structured_final(sample_alert):
    seen = []
    http = _client([
        _msg(tool_calls=[{"function": {"name": "analyze_command_line",
                                       "arguments": {"cmdline": sample_alert.process.cmdline}}}]),
        _msg("Шинжилгээ дууслаа."),
        _msg(json.dumps(FINAL, ensure_ascii=False)),
    ], seen)
    v = run_agent_ollama(sample_alert, http=http)

    assert v.verdict == "true_positive" and v.tool_calls == 1
    assert [a.target for a in v.proposed_actions] == ["win-victim-01"]  # "admin" alert-д байхгүй
    assert seen[0]["tools"] and "format" not in seen[0]
    assert seen[1]["messages"][-1]["role"] == "tool" and "IEX" in seen[1]["messages"][-1]["content"]
    assert seen[2]["format"]["type"] == "object" and "tools" not in seen[2]


def test_ollama_down_falls_back(sample_alert):
    def boom(request):
        raise httpx.ConnectError("refused")

    v = run_agent_ollama(sample_alert, http=httpx.Client(transport=httpx.MockTransport(boom)))
    assert v.verdict == "needs_human" and "Ollama" in v.reasoning[0]


def test_ollama_bad_json_falls_back(sample_alert):
    http = _client([_msg("done"), _msg("{not json"), _msg("{still not json")], [])
    assert run_agent_ollama(sample_alert, http=http).verdict == "needs_human"


def test_ollama_retries_final_json_once(sample_alert):
    http = _client([_msg("done"), _msg("{truncated"), _msg(json.dumps(FINAL))], [])
    assert run_agent_ollama(sample_alert, http=http).verdict == "true_positive"


def test_language_placeholder_filled():
    import agent

    assert "{language}" not in agent.SYSTEM_PROMPT
