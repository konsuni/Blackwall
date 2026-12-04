"""Агентын loop-ийг хуурамч (fake) Claude client-ээр шалгана — API дуудахгүй, мөнгө зарахгүй."""

import json
from types import SimpleNamespace as NS

import anthropic
import httpx

import agent


class FakeClient:
    def __init__(self, responses):
        self._responses = list(responses)
        self.calls = []
        self.beta = NS(messages=NS(create=self._create))

    def _create(self, **kwargs):
        self.calls.append(kwargs)
        r = self._responses.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


def tool_use(id_, name, input_):
    return NS(type="tool_use", id=id_, name=name, input=input_)


def text(s):
    return NS(type="text", text=s)


def final(payload, stop="end_turn"):
    return NS(stop_reason=stop, content=[text(json.dumps(payload, ensure_ascii=False))])


GOOD = {
    "verdict": "true_positive",
    "confidence": 0.92,
    "mitre_technique": "T1059.001",
    "summary": "Encoded PowerShell IEX ажилласан.",
    "reasoning": ["-enc payload нь IEX болж задарсан."],
    "proposed_actions": [
        {"type": "isolate_host", "target": "win-victim-01"},
        {"type": "isolate_host", "target": "evil-target"},
    ],
}


def test_full_loop_with_tool_call(sample_alert):
    client = FakeClient([
        NS(stop_reason="tool_use", content=[
            tool_use("t1", "analyze_command_line", {"cmdline": sample_alert.process.cmdline}),
            tool_use("t2", "get_mitre_technique", {"technique_id": "T1059.001"}),
        ]),
        final(GOOD),
    ])
    v = agent.run_agent(sample_alert, client=client)

    assert v.verdict == "true_positive"
    assert v.tool_calls == 2
    assert [a.target for a in v.proposed_actions] == ["win-victim-01"]  # guardrail хассан
    # Хоёр tool_result НЭГ user мессежээр буцсан эсэх
    # messages: [user prompt, assistant(tool_use), user(tool_results), assistant(final)]
    tool_msg = client.calls[1]["messages"][2]
    results = tool_msg["content"]
    assert tool_msg["role"] == "user" and len(results) == 2
    assert {r["tool_use_id"] for r in results} == {"t1", "t2"}
    assert "IEX" in results[0]["content"]


def test_alert_is_wrapped_as_untrusted_data(sample_alert):
    client = FakeClient([final(GOOD)])
    agent.run_agent(sample_alert, client=client)
    prompt = client.calls[0]["messages"][0]["content"]
    assert "<alert_data>" in prompt and "</alert_data>" in prompt
    assert "untrusted" in client.calls[0]["system"]


def test_invalid_json_falls_back(sample_alert):
    client = FakeClient([NS(stop_reason="end_turn", content=[text("not json")])])
    v = agent.run_agent(sample_alert, client=client)
    assert v.verdict == "needs_human" and v.confidence == 0.0


def test_refusal_falls_back(sample_alert):
    client = FakeClient([NS(stop_reason="refusal", content=[])])
    assert agent.run_agent(sample_alert, client=client).verdict == "needs_human"


def test_api_error_falls_back(sample_alert):
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    err = anthropic.APIConnectionError(request=req)
    v = agent.run_agent(sample_alert, client=FakeClient([err]))
    assert v.verdict == "needs_human"


def test_max_turns(sample_alert, monkeypatch):
    monkeypatch.setattr(agent.config, "MAX_TURNS", 2)
    loop = NS(stop_reason="tool_use", content=[tool_use("t", "get_mitre_technique", {"technique_id": "T1110"})])
    v = agent.run_agent(sample_alert, client=FakeClient([loop, loop]))
    assert v.verdict == "needs_human" and v.tool_calls == 2


def test_long_fields_are_truncated(sample_alert):
    long = sample_alert.model_copy(update={"raw": {"x": "A" * 10000}})
    assert "TRUNCATED" in agent.build_user_prompt(long)


def test_http_endpoint_stub_mode(sample_alert, monkeypatch):
    from fastapi.testclient import TestClient
    import main

    monkeypatch.setattr(main.config, "AGENT_MODE", "stub")
    c = TestClient(main.app)
    assert c.get("/health").json()["mode"] == "stub"
    r = c.post("/triage", json=sample_alert.model_dump(mode="json"))
    assert r.status_code == 200 and r.json()["verdict"] == "needs_human"
