"""Blackwall backend API (Member 4).

Flow: POST /alerts -> POST /alerts/{id}/triage (calls the agent) -> verdict + pending actions
      -> human: POST /actions/{id}/approve or /reject -> dry-run execution, who/when logged.

Run:   uvicorn app.main:app --reload --port 8001     (the agent runs on :8000)
Docs:  http://localhost:8001/docs
"""

from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from typing import Optional, Union

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from . import config, intel, responder
from .agent_client import AgentError, get_agent
from .schemas import Action, Alert, AlertDetail, AlertIn, Decision, FeedbackIn, StoredAlert
from .store import get_store

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("blackwall")

app = FastAPI(title="Blackwall backend", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


@app.get("/health")
def health():
    return {"status": "ok", "store": config.STORE, "agent_url": config.AGENT_URL, "dry_run": config.DRY_RUN}


# ---------- alerts ----------

@app.post("/alerts")
def ingest(body: Union[AlertIn, list[AlertIn]], store=Depends(get_store)):
    """Store one alert or a list. Re-sending the same alert_id updates it (idempotent)."""
    alerts = body if isinstance(body, list) else [body]
    for a in alerts:
        store.upsert_alert(a)
    return {"stored": len(alerts), "alert_ids": [a.alert_id for a in alerts]}


@app.get("/alerts", response_model=list[StoredAlert])
def list_alerts(limit: int = Query(100, ge=1, le=1000), status: Optional[str] = None, store=Depends(get_store)):
    return store.list_alerts(limit, status)


@app.get("/alerts/{alert_id}", response_model=AlertDetail)
def get_alert(alert_id: str, store=Depends(get_store)):
    alert = _require_alert(store, alert_id)
    return AlertDetail(alert=alert, verdict=store.latest_verdict(alert_id), actions=store.list_actions(alert_id))


@app.post("/alerts/{alert_id}/triage")
def triage(alert_id: str, run_id: Optional[str] = None, create_actions: bool = True,
           store=Depends(get_store), agent=Depends(get_agent)):
    """Send the alert to the agent, save the verdict and trace, queue proposed actions as pending.

    The evaluation runner calls this with create_actions=false so repeated runs don't pile up actions.
    """
    alert = _require_alert(store, alert_id)
    store.set_alert_status(alert_id, "triaging")
    start = time.perf_counter()
    try:
        # Only the shared contract fields go to the agent, never the evaluation label.
        v = agent.triage(Alert.model_validate(alert.model_dump(include=set(Alert.model_fields))))
    except AgentError as exc:
        latency = int((time.perf_counter() - start) * 1000)
        store.insert_trace({"alert_id": alert_id, "ok": False, "error": str(exc)[:1000], "latency_ms": latency})
        store.set_alert_status(alert_id, "error")
        log.warning("triage failed for %s: %s", alert_id, exc)
        raise HTTPException(502, "Triage agent unavailable or failed. See agent_traces.")
    latency = int((time.perf_counter() - start) * 1000)

    row = v.model_dump(mode="json")
    row.update(alert_id=alert_id, run_id=run_id)
    verdict_id = store.insert_verdict(row)
    store.insert_trace({"alert_id": alert_id, "verdict_id": verdict_id, "ok": True, "latency_ms": latency,
                        "model": v.model, "input_tokens": v.input_tokens, "output_tokens": v.output_tokens,
                        "tool_calls": v.tool_calls})

    actions = []
    if create_actions and v.verdict != "false_positive":
        actions = store.insert_actions([
            {"alert_id": alert_id, "verdict_id": verdict_id, "type": a.type, "target": a.target,
             "dry_run": config.DRY_RUN}
            for a in v.proposed_actions
        ])
    store.set_alert_status(alert_id, "triaged")
    return {"verdict_id": verdict_id, "latency_ms": latency, "verdict": v,
            "pending_action_ids": [a["id"] for a in actions]}


@app.post("/alerts/{alert_id}/feedback", status_code=201)
def feedback(alert_id: str, body: FeedbackIn, store=Depends(get_store)):
    _require_alert(store, alert_id)
    latest = store.latest_verdict(alert_id)
    if not latest:
        raise HTTPException(409, "Alert has no verdict yet.")
    store.insert_feedback({"alert_id": alert_id, "verdict_id": latest["id"], **body.model_dump()})
    return {"ok": True}


# ---------- actions (human approval) ----------

@app.get("/actions", response_model=list[Action])
def list_actions(status: Optional[str] = None, alert_id: Optional[str] = None, store=Depends(get_store)):
    return store.list_actions(alert_id, status)


@app.post("/actions/{action_id}/approve", response_model=Action)
def approve(action_id: int, body: Decision, store=Depends(get_store)):
    action = _require_pending(store, action_id)
    decided = {"decided_by": body.analyst, "decided_at": datetime.now(timezone.utc)}
    try:
        result = responder.execute(action["type"], action["target"], action["dry_run"])
        status = "executed"
    except Exception as exc:  # the decision is still logged even if execution fails
        result, status = f"FAILED: {exc}", "failed"
    log.info("action %s %s by %s: %s", action_id, status, body.analyst, result)
    return store.update_action(action_id, {**decided, "status": status, "result": result})


@app.post("/actions/{action_id}/reject", response_model=Action)
def reject(action_id: int, body: Decision, store=Depends(get_store)):
    _require_pending(store, action_id)
    return store.update_action(action_id, {"status": "rejected", "decided_by": body.analyst,
                                           "decided_at": datetime.now(timezone.utc)})


# ---------- threat intel (cached) ----------

@app.get("/intel/ip/{ip}")
def intel_ip(ip: str, store=Depends(get_store)):
    return intel.lookup_ip(store, ip)


@app.get("/intel/hash/{file_hash}")
def intel_hash(file_hash: str, store=Depends(get_store)):
    return intel.lookup_hash(store, file_hash)


# ---------- helpers ----------

def _require_alert(store, alert_id: str) -> StoredAlert:
    alert = store.get_alert(alert_id)
    if not alert:
        raise HTTPException(404, "Alert not found.")
    return alert


def _require_pending(store, action_id: int) -> dict:
    action = store.get_action(action_id)
    if not action:
        raise HTTPException(404, "Action not found.")
    if action["status"] != "pending":
        raise HTTPException(409, f"Action is already {action['status']}.")
    return action
