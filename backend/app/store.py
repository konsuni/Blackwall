"""Storage layer. SupabaseStore for real use, MemoryStore for tests and quick local runs.

Both have the same methods, so the API code doesn't care which one it gets.
"""

from __future__ import annotations

import itertools
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from . import config
from .schemas import AlertIn, StoredAlert


def _now() -> datetime:
    return datetime.now(timezone.utc)


def rule_level_of(alert: AlertIn) -> Optional[int]:
    """Wazuh rule.level if the raw event carries it."""
    rule = alert.raw.get("rule") if isinstance(alert.raw, dict) else None
    level = rule.get("level") if isinstance(rule, dict) else alert.raw.get("rule_level")
    try:
        return int(level) if level is not None else None
    except (TypeError, ValueError):
        return None


def alert_to_row(alert: AlertIn) -> dict[str, Any]:
    d = alert.model_dump(mode="json")
    return {
        "alert_id": d["alert_id"], "timestamp": d["timestamp"], "source": d["source"],
        "rule_id": d["rule_id"], "rule_name": d["rule_name"], "rule_level": rule_level_of(alert),
        "severity": d["severity"], "mitre_technique": d["mitre_technique"],
        "host_name": d["host"]["name"], "host_ip": d["host"]["ip"], "user": d["user"],
        "process": d["process"], "network": d["network"], "file_hash": d["file_hash"],
        "count": d["count"], "raw": d["raw"], "label": d["label"],
    }


def row_to_alert(row: dict[str, Any]) -> StoredAlert:
    return StoredAlert(
        alert_id=row["alert_id"], timestamp=row["timestamp"], source=row["source"],
        rule_id=row["rule_id"], rule_name=row["rule_name"], severity=row["severity"],
        mitre_technique=row.get("mitre_technique"),
        host={"name": row["host_name"], "ip": row.get("host_ip")}, user=row.get("user"),
        process=row.get("process") or {}, network=row.get("network") or {},
        file_hash=row.get("file_hash"), count=row.get("count", 1), raw=row.get("raw") or {},
        label=row.get("label"), status=row.get("status", "new"), rule_level=row.get("rule_level"),
    )


class MemoryStore:
    """In-process store. Data is lost on restart."""

    def __init__(self) -> None:
        self.tables: dict[str, Any] = {
            "alerts": {}, "verdicts": [], "agent_traces": [], "actions": [], "feedback": [], "intel_cache": {},
        }
        self._ids = itertools.count(1)

    # alerts
    def upsert_alert(self, alert: AlertIn) -> None:
        old = self.tables["alerts"].get(alert.alert_id, {})
        self.tables["alerts"][alert.alert_id] = {**alert_to_row(alert), "status": old.get("status", "new"),
                                                 "created_at": old.get("created_at", _now().isoformat())}

    def get_alert(self, alert_id: str) -> Optional[StoredAlert]:
        row = self.tables["alerts"].get(alert_id)
        return row_to_alert(row) if row else None

    def list_alerts(self, limit: int, status: Optional[str]) -> list[StoredAlert]:
        rows = [r for r in self.tables["alerts"].values() if not status or r["status"] == status]
        rows.sort(key=lambda r: r["timestamp"], reverse=True)
        return [row_to_alert(r) for r in rows[:limit]]

    def set_alert_status(self, alert_id: str, status: str) -> None:
        self.tables["alerts"][alert_id]["status"] = status

    # verdicts / traces
    def insert_verdict(self, row: dict[str, Any]) -> int:
        row = {**row, "id": next(self._ids), "created_at": _now().isoformat()}
        self.tables["verdicts"].append(row)
        return row["id"]

    def latest_verdict(self, alert_id: str) -> Optional[dict[str, Any]]:
        rows = [v for v in self.tables["verdicts"] if v["alert_id"] == alert_id]
        return rows[-1] if rows else None

    def insert_trace(self, row: dict[str, Any]) -> None:
        self.tables["agent_traces"].append({**row, "id": next(self._ids)})

    # actions
    def insert_actions(self, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out = []
        for r in rows:
            r = {"status": "pending", "decided_by": None, "decided_at": None, "result": None, **r,
                 "id": next(self._ids)}
            self.tables["actions"].append(r)
            out.append(r)
        return out

    def get_action(self, action_id: int) -> Optional[dict[str, Any]]:
        return next((a for a in self.tables["actions"] if a["id"] == action_id), None)

    def update_action(self, action_id: int, fields: dict[str, Any]) -> dict[str, Any]:
        a = self.get_action(action_id)
        a.update(fields)
        return a

    def list_actions(self, alert_id: Optional[str] = None, status: Optional[str] = None) -> list[dict[str, Any]]:
        return [a for a in self.tables["actions"]
                if (not alert_id or a["alert_id"] == alert_id) and (not status or a["status"] == status)]

    # feedback
    def insert_feedback(self, row: dict[str, Any]) -> None:
        self.tables["feedback"].append({**row, "id": next(self._ids)})

    # intel cache
    def cache_get(self, kind: str, key: str, max_age_days: int) -> Optional[dict[str, Any]]:
        hit = self.tables["intel_cache"].get((kind, key))
        if hit and hit["checked_at"] > _now() - timedelta(days=max_age_days):
            return hit["result"]
        return None

    def cache_put(self, kind: str, key: str, provider: str, result: dict[str, Any]) -> None:
        self.tables["intel_cache"][(kind, key)] = {"provider": provider, "result": result, "checked_at": _now()}


class SupabaseStore:
    """Same interface, backed by Supabase tables from schema.sql."""

    def __init__(self, url: str, key: str) -> None:
        from supabase import create_client

        self.db = create_client(url, key)

    def upsert_alert(self, alert: AlertIn) -> None:
        self.db.table("alerts").upsert(alert_to_row(alert), on_conflict="alert_id").execute()

    def get_alert(self, alert_id: str) -> Optional[StoredAlert]:
        rows = self.db.table("alerts").select("*").eq("alert_id", alert_id).limit(1).execute().data
        return row_to_alert(rows[0]) if rows else None

    def list_alerts(self, limit: int, status: Optional[str]) -> list[StoredAlert]:
        q = self.db.table("alerts").select("*").order("timestamp", desc=True).limit(limit)
        if status:
            q = q.eq("status", status)
        return [row_to_alert(r) for r in q.execute().data]

    def set_alert_status(self, alert_id: str, status: str) -> None:
        self.db.table("alerts").update({"status": status}).eq("alert_id", alert_id).execute()

    def insert_verdict(self, row: dict[str, Any]) -> int:
        return self.db.table("verdicts").insert(row).execute().data[0]["id"]

    def latest_verdict(self, alert_id: str) -> Optional[dict[str, Any]]:
        rows = (self.db.table("verdicts").select("*").eq("alert_id", alert_id)
                .order("created_at", desc=True).limit(1).execute().data)
        return rows[0] if rows else None

    def insert_trace(self, row: dict[str, Any]) -> None:
        self.db.table("agent_traces").insert(row).execute()

    def insert_actions(self, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return self.db.table("actions").insert(rows).execute().data if rows else []

    def get_action(self, action_id: int) -> Optional[dict[str, Any]]:
        rows = self.db.table("actions").select("*").eq("id", action_id).limit(1).execute().data
        return rows[0] if rows else None

    def update_action(self, action_id: int, fields: dict[str, Any]) -> dict[str, Any]:
        fields = {k: (v.isoformat() if isinstance(v, datetime) else v) for k, v in fields.items()}
        return self.db.table("actions").update(fields).eq("id", action_id).execute().data[0]

    def list_actions(self, alert_id: Optional[str] = None, status: Optional[str] = None) -> list[dict[str, Any]]:
        q = self.db.table("actions").select("*").order("created_at", desc=True)
        if alert_id:
            q = q.eq("alert_id", alert_id)
        if status:
            q = q.eq("status", status)
        return q.execute().data

    def insert_feedback(self, row: dict[str, Any]) -> None:
        self.db.table("feedback").insert(row).execute()

    def cache_get(self, kind: str, key: str, max_age_days: int) -> Optional[dict[str, Any]]:
        since = (_now() - timedelta(days=max_age_days)).isoformat()
        rows = (self.db.table("intel_cache").select("result").eq("kind", kind).eq("key", key)
                .gte("checked_at", since).limit(1).execute().data)
        return rows[0]["result"] if rows else None

    def cache_put(self, kind: str, key: str, provider: str, result: dict[str, Any]) -> None:
        self.db.table("intel_cache").upsert(
            {"kind": kind, "key": key, "provider": provider, "result": result, "checked_at": _now().isoformat()},
            on_conflict="kind,key",
        ).execute()


_store = None


def get_store():
    global _store
    if _store is None:
        if config.STORE == "supabase":
            if not (config.SUPABASE_URL and config.SUPABASE_KEY):
                raise RuntimeError("BACKEND_STORE=supabase needs SUPABASE_URL and SUPABASE_SERVICE_KEY")
            _store = SupabaseStore(config.SUPABASE_URL, config.SUPABASE_KEY)
        else:
            _store = MemoryStore()
    return _store
