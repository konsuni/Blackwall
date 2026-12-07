"""Fails if backend/app/schemas.py drifts from the team contract in agent/schemas.py."""

import importlib.util
from pathlib import Path

from app import schemas as ours

AGENT_SCHEMAS = Path(__file__).resolve().parents[2] / "agent" / "schemas.py"


def _load_agent():
    spec = importlib.util.spec_from_file_location("agent_schemas", AGENT_SCHEMAS)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_alert_and_verdict_match_agent_contract():
    theirs = _load_agent()
    for name in ("Alert", "Verdict", "ProposedAction", "Host", "Process", "Network"):
        assert getattr(ours, name).model_json_schema() == getattr(theirs, name).model_json_schema(), name
