"""Calls Member 3's triage service: POST {AGENT_URL}/triage."""

from __future__ import annotations

import httpx

from . import config
from .schemas import Alert, Verdict


class AgentError(RuntimeError):
    pass


class AgentClient:
    def __init__(self, base_url: str = config.AGENT_URL, timeout: float = config.AGENT_TIMEOUT) -> None:
        self.base_url = base_url
        self.timeout = timeout

    def triage(self, alert: Alert) -> Verdict:
        # Send only the shared contract fields: never the evaluation label.
        payload = Alert.model_validate(alert.model_dump()).model_dump(mode="json")
        try:
            r = httpx.post(f"{self.base_url}/triage", json=payload, timeout=self.timeout)
            r.raise_for_status()
        except httpx.HTTPError as exc:
            raise AgentError(f"agent call failed: {exc}") from exc
        return Verdict.model_validate(r.json())


_client: AgentClient | None = None


def get_agent() -> AgentClient:
    global _client
    if _client is None:
        _client = AgentClient()
    return _client
