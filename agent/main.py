"""AI SOC triage service.

Горим (AGENT_MODE):
  llm  — LLM агент (agent.py) ажиллана. Provider-ийг AGENT_PROVIDER-оор сонгоно.
  stub — LLM дуудахгүй, хуурамч дүгнэлт (API key-гүй туршихад).

Ажиллуулах:   uvicorn main:app --reload
Туршилт:      http://localhost:8000/docs
"""

import logging

from fastapi import FastAPI

import config
from agent import stub_triage  # noqa: F401  (хуучин импортуудад)
from agent import triage as run_triage
from schemas import Alert, Verdict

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
    """Alert авч дүгнэлт буцаана (AGENT_MODE-оор llm эсвэл stub)."""
    return run_triage(alert)
