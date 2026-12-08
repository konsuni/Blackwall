"""API models.

Alert and Verdict MUST match agent/schemas.py (the team contract). If that file changes,
change these too; tests/test_schemas_match.py fails when they drift apart.
"""

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

# ---------- Shared contract (copied from agent/schemas.py) ----------


class Host(BaseModel):
    name: str
    ip: Optional[str] = None


class Process(BaseModel):
    name: Optional[str] = None
    cmdline: Optional[str] = None
    parent: Optional[str] = None


class Network(BaseModel):
    src_ip: Optional[str] = None
    dst_ip: Optional[str] = None


class Alert(BaseModel):
    alert_id: str
    timestamp: datetime
    source: str = "wazuh"
    rule_id: str
    rule_name: str
    severity: Literal["low", "medium", "high", "critical"]
    mitre_technique: Optional[str] = None
    host: Host
    user: Optional[str] = None
    process: Process = Field(default_factory=Process)
    network: Network = Field(default_factory=Network)
    file_hash: Optional[str] = None
    count: int = 1
    raw: dict[str, Any] = Field(default_factory=dict)


# The only three actions that exist. Anything else fails validation (teacher feedback, part 3).
ActionType = Literal["block_ip", "isolate_host", "kill_process"]
VerdictLabel = Literal["true_positive", "false_positive", "needs_human"]


class ProposedAction(BaseModel):
    type: ActionType
    target: str


class Verdict(BaseModel):
    alert_id: str
    verdict: VerdictLabel
    confidence: float = Field(ge=0.0, le=1.0)
    mitre_technique: Optional[str] = None
    summary: str
    reasoning: list[str]
    proposed_actions: list[ProposedAction] = Field(default_factory=list)
    tool_calls: int = 0
    duration_ms: int = 0
    model: Optional[str] = None
    input_tokens: int = 0
    output_tokens: int = 0


# ---------- Backend-only models ----------


class AlertIn(Alert):
    """An alert sent to POST /alerts. `label` is ground truth, only for the evaluation set."""

    label: Optional[VerdictLabel] = None


class StoredAlert(AlertIn):
    status: Literal["new", "triaging", "triaged", "error"] = "new"
    rule_level: Optional[int] = None


class Action(BaseModel):
    id: int
    alert_id: str
    verdict_id: Optional[int] = None
    type: ActionType
    target: str
    status: Literal["pending", "approved", "rejected", "executed", "failed"] = "pending"
    dry_run: bool = True
    decided_by: Optional[str] = None
    decided_at: Optional[datetime] = None
    result: Optional[str] = None


class Decision(BaseModel):
    analyst: str = Field(min_length=1, max_length=100)


class FeedbackIn(BaseModel):
    correct: bool
    analyst: str = Field(min_length=1, max_length=100)
    note: Optional[str] = Field(default=None, max_length=2000)


class AlertDetail(BaseModel):
    alert: StoredAlert
    verdict: Optional[dict[str, Any]] = None
    actions: list[Action] = Field(default_factory=list)
