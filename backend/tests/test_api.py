import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

from app import config, intel  # noqa: E402
from app.agent_client import AgentError, get_agent  # noqa: E402
from app.main import app  # noqa: E402
from app.schemas import Verdict  # noqa: E402
from app.store import MemoryStore, get_store  # noqa: E402

ALERT = {
    "alert_id": "a-1", "timestamp": "2026-12-10T08:15:00Z", "rule_id": "100201",
    "rule_name": "PowerShell encoded command", "severity": "high", "mitre_technique": "T1059.001",
    "host": {"name": "win-victim-01", "ip": "10.10.0.21"}, "user": "labuser",
    "process": {"name": "powershell.exe", "cmdline": "powershell -enc AAA", "parent": "cmd.exe"},
    "network": {"src_ip": None, "dst_ip": "203.0.113.66"}, "raw": {"rule": {"level": 12}},
}


class FakeAgent:
    def __init__(self, verdict="true_positive", actions=None, fail=False):
        self.verdict, self.fail, self.seen = verdict, fail, []
        self.actions = actions if actions is not None else [{"type": "isolate_host", "target": "win-victim-01"}]

    def triage(self, alert):
        self.seen.append(alert)
        if self.fail:
            raise AgentError("down")
        return Verdict(alert_id=alert.alert_id, verdict=self.verdict, confidence=0.9, summary="s",
                       reasoning=["r"], proposed_actions=self.actions, tool_calls=2, model="m",
                       input_tokens=100, output_tokens=50)


@pytest.fixture
def env():
    store, agent = MemoryStore(), FakeAgent()
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[get_agent] = lambda: agent
    yield TestClient(app), store, agent
    app.dependency_overrides.clear()


def test_ingest_list_and_get(env):
    c, store, _ = env
    assert c.post("/alerts", json={**ALERT, "label": "true_positive"}).json()["stored"] == 1
    assert c.post("/alerts", json=[ALERT, {**ALERT, "alert_id": "a-2"}]).json()["stored"] == 2  # upsert
    assert [a["alert_id"] for a in c.get("/alerts").json()] == ["a-2", "a-1"] or len(c.get("/alerts").json()) == 2
    d = c.get("/alerts/a-1").json()
    assert d["alert"]["rule_level"] == 12 and d["verdict"] is None
    assert c.get("/alerts/nope").status_code == 404


def test_bad_alert_rejected(env):
    c, _, _ = env
    assert c.post("/alerts", json={**ALERT, "severity": "extreme"}).status_code == 422


def test_triage_saves_verdict_trace_and_pending_actions(env):
    c, store, agent = env
    c.post("/alerts", json={**ALERT, "label": "true_positive"})
    r = c.post("/alerts/a-1/triage").json()
    assert r["verdict"]["verdict"] == "true_positive" and len(r["pending_action_ids"]) == 1
    assert "label" not in agent.seen[0].model_dump()  # label never leaks
    assert store.tables["agent_traces"][0]["input_tokens"] == 100
    d = c.get("/alerts/a-1").json()
    assert d["alert"]["status"] == "triaged" and d["actions"][0]["status"] == "pending"


def test_eval_runs_do_not_create_actions(env):
    c, store, _ = env
    c.post("/alerts", json=ALERT)
    c.post("/alerts/a-1/triage", params={"run_id": "x", "create_actions": "false"})
    assert store.tables["actions"] == [] and store.tables["verdicts"][0]["run_id"] == "x"


def test_agent_failure_is_logged(env):
    c, store, agent = env
    agent.fail = True
    c.post("/alerts", json=ALERT)
    assert c.post("/alerts/a-1/triage").status_code == 502
    assert store.tables["agent_traces"][0]["ok"] is False
    assert c.get("/alerts/a-1").json()["alert"]["status"] == "error"


def test_approve_runs_dry_run_and_logs_who(env):
    c, _, _ = env
    c.post("/alerts", json=ALERT)
    aid = c.post("/alerts/a-1/triage").json()["pending_action_ids"][0]
    a = c.post(f"/actions/{aid}/approve", json={"analyst": "analyst1"}).json()
    assert a["status"] == "executed" and a["result"].startswith("DRY RUN") and a["decided_by"] == "analyst1"
    assert c.post(f"/actions/{aid}/approve", json={"analyst": "x"}).status_code == 409  # no double run
    assert c.post(f"/actions/{aid}/reject", json={"analyst": "x"}).status_code == 409


def test_reject(env):
    c, _, _ = env
    c.post("/alerts", json=ALERT)
    aid = c.post("/alerts/a-1/triage").json()["pending_action_ids"][0]
    assert c.post(f"/actions/{aid}/reject", json={"analyst": "a"}).json()["status"] == "rejected"
    assert c.get("/actions", params={"status": "pending"}).json() == []


def test_unknown_action_type_cannot_exist():
    with pytest.raises(Exception):
        Verdict(alert_id="x", verdict="true_positive", confidence=1, summary="s", reasoning=[],
                proposed_actions=[{"type": "run_shell", "target": "rm -rf /"}])


def test_feedback(env):
    c, store, _ = env
    c.post("/alerts", json=ALERT)
    assert c.post("/alerts/a-1/feedback", json={"correct": True, "analyst": "a"}).status_code == 409
    c.post("/alerts/a-1/triage")
    assert c.post("/alerts/a-1/feedback", json={"correct": False, "analyst": "a", "note": "n"}).status_code == 201
    assert store.tables["feedback"][0]["correct"] is False


def test_intel_cache_hits_api_once(env, monkeypatch):
    c, _, _ = env
    calls = []
    monkeypatch.setattr(config, "ABUSEIPDB_KEY", "k")
    monkeypatch.setattr(intel, "_abuseipdb", lambda ip: calls.append(ip) or {"ip": ip, "reputation": "malicious"})
    assert c.get("/intel/ip/45.155.205.233").json()["cached"] is False
    assert c.get("/intel/ip/45.155.205.233").json()["cached"] is True
    assert calls == ["45.155.205.233"]
    assert c.get("/intel/ip/10.0.0.5").json()["reputation"] == "internal"
    assert "error" in c.get("/intel/hash/nothex").json()


def test_metrics_and_baseline():
    from baseline import predict
    from metrics import compute

    m = compute([("true_positive", "true_positive"), ("true_positive", "needs_human"),
                 ("true_positive", "false_positive"), ("false_positive", "false_positive")])
    assert m["recall_tp"] == round(1 / 3, 3) and m["recall_tp_incl_escalated"] == round(2 / 3, 3)
    assert m["precision_tp"] == 1.0 and m["missed_attacks"] == 1 and m["needs_human_rate"] == 0.25
    assert predict({"raw": {"rule": {"level": 10}}}, 10) == "true_positive"
    assert predict({"severity": "medium", "raw": {}}, 10) == "false_positive"


def test_otrf_mapping(tmp_path):
    from load_otrf import convert

    events = [
        {"EventID": 10, "Hostname": "WORKSTATION5", "SourceImage": "C:\\Tools\\mimi.exe",
         "TargetImage": "C:\\Windows\\system32\\lsass.exe", "GrantedAccess": "0x1010",
         "@timestamp": "2020-09-21T19:00:01.000Z"},
        {"EventID": 1, "Hostname": "WORKSTATION5", "Image": "C:\\Windows\\notepad.exe",
         "CommandLine": "notepad.exe", "Hashes": "MD5=AA,SHA256=" + "b" * 64, "@timestamp": "2020-09-21 19:00:02"},
        {"EventID": 9999},
    ]
    f = tmp_path / "d.json"
    f.write_text("\n".join(json.dumps(e) for e in events))
    cases = convert(f, "T1003.001", "true_positive", "lsass", 10)
    assert len(cases) == 1
    a = cases[0]["alert"]
    assert a["rule_name"] == "Sysmon - LSASS process access" and a["severity"] == "critical"
    all_cases = convert(f, None, "false_positive", None, 10)
    assert len(all_cases) == 2 and all_cases[1]["alert"]["file_hash"] == "b" * 64
    from app.schemas import Alert
    for c in all_cases:
        Alert.model_validate(c["alert"])  # every converted alert fits the team schema
