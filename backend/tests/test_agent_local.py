"""AGENT_URL=local: the backend imports agent/agent.py and calls it in-process (no HTTP, no LLM here)."""

import sys

import pytest

from app import agent_client, config
from app.agent_client import AgentClient, AgentError, LocalAgentClient, get_agent
from app.schemas import Alert, Verdict

ALERT = {
    "alert_id": "a-1", "timestamp": "2026-12-10T08:15:00Z", "rule_id": "100201",
    "rule_name": "PowerShell encoded command", "severity": "high", "mitre_technique": "T1059.001",
    "host": {"name": "win-victim-01", "ip": "10.10.0.21"}, "user": "labuser",
    "process": {"name": "powershell.exe", "cmdline": "powershell -enc AAA", "parent": "cmd.exe"},
    "raw": {"rule": {"level": 12}},
}


def test_real_agent_import_in_stub_mode(monkeypatch):
    monkeypatch.setenv("AGENT_MODE", "stub")
    monkeypatch.setenv("AGENT_INTEL_MODE", "mock")
    triage = agent_client._load_local_triage()
    monkeypatch.setattr(sys.modules["config"], "AGENT_MODE", "stub")  # the agent's config module

    v = LocalAgentClient(triage).triage(Alert.model_validate(ALERT))
    assert isinstance(v, Verdict)
    assert v.alert_id == "a-1" and v.verdict == "needs_human" and v.summary.startswith("[STUB]")


def test_agent_exception_becomes_agent_error():
    def boom(_payload):
        raise RuntimeError("kaboom")

    with pytest.raises(AgentError):
        LocalAgentClient(boom).triage(Alert.model_validate(ALERT))


def test_get_agent_picks_mode(monkeypatch):
    for url, cls in (("local", LocalAgentClient), ("http://127.0.0.1:8000", AgentClient)):
        monkeypatch.setattr(agent_client, "_client", None)
        monkeypatch.setattr(config, "AGENT_URL", url)
        assert isinstance(get_agent(), cls)
    monkeypatch.setattr(agent_client, "_client", None)
