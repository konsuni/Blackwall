"""Alert ба дүгнэлтийн схем (баримтын «Интерфейс» хэсгийн дагуу).

Alert схем  -> Гишүүн 2 үүсгэнэ, Гишүүн 3, 4, 5 хэрэглэнэ.
Verdict схем -> Гишүүн 3 (бид) үүсгэнэ, Гишүүн 4, 5 хэрэглэнэ.
Схем өөрчлөх бол бүх гишүүнд мэдэгдэнэ.
"""

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


# ---------- Alert схем ----------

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


# ---------- Дүгнэлтийн схем ----------

# Агент зөвхөн энэ жагсаалтаас үйлдэл санал болгоно (shell команд хэзээ ч үгүй).
ActionType = Literal["block_ip", "isolate_host", "kill_process"]


class ProposedAction(BaseModel):
    type: ActionType
    target: str


class Verdict(BaseModel):
    alert_id: str
    verdict: Literal["true_positive", "false_positive", "needs_human"]
    confidence: float = Field(ge=0.0, le=1.0)
    mitre_technique: Optional[str] = None
    summary: str
    reasoning: list[str]
    proposed_actions: list[ProposedAction] = Field(default_factory=list)
    tool_calls: int = 0
    duration_ms: int = 0
    # Бүртгэлийн нэмэлт талбарууд (анхдагч утгатай тул хуучин хэрэглэгчдэд нөлөөлөхгүй).
    model: Optional[str] = None
    input_tokens: int = 0
    output_tokens: int = 0
