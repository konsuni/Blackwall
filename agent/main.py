"""AI SOC triage service.

Горим (AGENT_MODE):
  llm  — Claude агент (agent.py) ажиллана. ANTHROPIC_API_KEY шаардлагатай.
  stub — LLM дуудахгүй, хуурамч дүгнэлт (API key-гүй туршихад).

Ажиллуулах:   uvicorn main:app --reload
Туршилт:      http://localhost:8000/docs
"""

import logging
import time

from fastapi import FastAPI

import config
from agent import run_agent
from schemas import Alert, ProposedAction, Verdict
from tools import record_alert

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

app = FastAPI(title="AI SOC Triage Agent", version="0.2.0")


@app.get("/health")
def health():
    llm = config.AGENT_MODE == "llm"
    return {
        "status": "ok",
        "mode": config.AGENT_MODE,
        "provider": config.PROVIDER if llm else None,
        "model": config.active_model() if llm else None,
    }


@app.post("/triage", response_model=Verdict)
def triage(alert: Alert) -> Verdict:
    """Alert авч дүгнэлт буцаана."""
    record_alert(alert)
    if config.AGENT_MODE == "llm":
        return run_agent(alert)
    return stub_triage(alert)


def stub_triage(alert: Alert) -> Verdict:
    """LLM-гүй хуурамч логик (AGENT_MODE=stub)."""
    start = time.time()

    if alert.severity in ("high", "critical"):
        verdict = Verdict(
            alert_id=alert.alert_id,
            verdict="needs_human",
            confidence=0.5,
            mitre_technique=alert.mitre_technique,
            summary=f"[STUB] {alert.rule_name} — {alert.host.name} дээр шалгах шаардлагатай.",
            reasoning=[f"Severity нь {alert.severity} байна.", "Stub горим: LLM шинжилгээ идэвхгүй."],
            proposed_actions=[ProposedAction(type="isolate_host", target=alert.host.name)],
        )
    else:
        verdict = Verdict(
            alert_id=alert.alert_id,
            verdict="false_positive",
            confidence=0.5,
            mitre_technique=alert.mitre_technique,
            summary=f"[STUB] {alert.rule_name} — эрсдэл багатай гэж үзэв.",
            reasoning=[f"Severity нь {alert.severity} байна.", "Stub горим: LLM шинжилгээ идэвхгүй."],
        )

    verdict.duration_ms = int((time.time() - start) * 1000)
    return verdict
