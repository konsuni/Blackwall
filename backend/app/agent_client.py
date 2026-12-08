"""Calls Member 3's triage agent.

Two modes, picked with AGENT_URL:
  AGENT_URL=http://...  -> POST {AGENT_URL}/triage on the separate agent service (agent/main.py).
  AGENT_URL=local       -> import the agent and call it in this process (no second service to deploy).
                           Needs the agent's packages: pip install -r ../agent/requirements.txt
                           The agent reads its own settings (AGENT_PROVIDER, GEMINI_API_KEY, ...) from
                           agent/.env or the environment.
"""

from __future__ import annotations

import sys
import threading
from pathlib import Path
from typing import Any, Callable

import httpx

from . import config
from .schemas import Alert, Verdict

AGENT_DIR = Path(__file__).resolve().parents[2] / "agent"


class AgentError(RuntimeError):
    pass


def _payload(alert: Alert) -> dict[str, Any]:
    # Send only the shared contract fields: never the evaluation label.
    return Alert.model_validate(alert.model_dump()).model_dump(mode="json")


class AgentClient:
    def __init__(self, base_url: str = config.AGENT_URL, timeout: float = config.AGENT_TIMEOUT) -> None:
        self.base_url = base_url
        self.timeout = timeout

    def triage(self, alert: Alert) -> Verdict:
        try:
            r = httpx.post(f"{self.base_url}/triage", json=_payload(alert), timeout=self.timeout)
            r.raise_for_status()
        except httpx.HTTPError as exc:
            raise AgentError(f"agent call failed: {exc}") from exc
        return Verdict.model_validate(r.json())


_import_lock = threading.Lock()


def _load_local_triage() -> Callable[[dict[str, Any]], Any]:
    """Imports agent/agent.py. The agent uses flat imports (import config, from schemas import ...),
    so its folder has to be on sys.path."""
    with _import_lock:
        if str(AGENT_DIR) not in sys.path:
            sys.path.insert(0, str(AGENT_DIR))
        try:
            from agent import triage  # agent/agent.py
        except ImportError as exc:
            raise AgentError(
                f"cannot import the agent from {AGENT_DIR}: {exc}. "
                "Install its packages: pip install -r ../agent/requirements.txt"
            ) from exc
    return triage


class LocalAgentClient:
    """Runs the agent in this process: same result as POST /triage, without HTTP."""

    def __init__(self, triage_fn: Callable[[dict[str, Any]], Any] | None = None) -> None:
        self._triage = triage_fn

    def triage(self, alert: Alert) -> Verdict:
        if self._triage is None:
            self._triage = _load_local_triage()
        try:
            result = self._triage(_payload(alert))
        except Exception as exc:  # the agent falls back to needs_human itself; this is a last resort
            raise AgentError(f"local agent failed: {exc}") from exc
        return Verdict.model_validate(result.model_dump(mode="json"))


_client: AgentClient | LocalAgentClient | None = None


def get_agent() -> AgentClient | LocalAgentClient:
    global _client
    if _client is None:
        _client = LocalAgentClient() if config.AGENT_URL.lower() == "local" else AgentClient()
    return _client
