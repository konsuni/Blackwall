"""Гадны threat intel болон Wazuh-тэй ярилцах давхарга.

- AbuseIPDB  — IP хаягийн нэр хүнд   (үнэгүй: өдөрт 1,000 хүсэлт)
- VirusTotal — файлын hash            (үнэгүй: минутад 4, өдөрт 500 хүсэлт)
- Wazuh Indexer — host дээрх сүүлийн alert-ууд (host_timeline)

Хязгаар бага тул нэг IP/hash-ийг ДАХИН асуухгүй: эхлээд cache-ээс шалгана.
Cache нь одоогоор локал SQLite файл. Гишүүн 4-ийн Supabase `intel_cache`
хүснэгт бэлэн болохоор `IntelCache`-ийг ижил интерфэйстэй (get/set) Supabase
хувилбараар солино — бусад код өөрчлөгдөхгүй.

API key-гүй бол эдгээр функц дуудагдахгүй (tools.py mock өгөгдөл ашиглана).
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from collections import deque
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Optional

import httpx

import config

# ---------------------------------------------------------------------------
# Cache
# ---------------------------------------------------------------------------


class IntelCache:
    """kind ("ip" | "hash") + key -> JSON үр дүн, TTL-тэй."""

    def __init__(self, path: str | Path, ttl_hours: float):
        self.ttl = ttl_hours * 3600
        self._lock = threading.Lock()
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(path), check_same_thread=False)
        self._db.execute(
            "CREATE TABLE IF NOT EXISTS intel_cache ("
            " kind TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, fetched_at REAL NOT NULL,"
            " PRIMARY KEY (kind, key))"
        )
        self._db.commit()

    def get(self, kind: str, key: str) -> Optional[dict[str, Any]]:
        with self._lock:
            row = self._db.execute(
                "SELECT value, fetched_at FROM intel_cache WHERE kind=? AND key=?", (kind, key)
            ).fetchone()
        if not row or time.time() - row[1] > self.ttl:
            return None
        return json.loads(row[0])

    def set(self, kind: str, key: str, value: dict[str, Any]) -> None:
        with self._lock:
            self._db.execute(
                "INSERT OR REPLACE INTO intel_cache (kind, key, value, fetched_at) VALUES (?, ?, ?, ?)",
                (kind, key, json.dumps(value, ensure_ascii=False), time.time()),
            )
            self._db.commit()


_cache: Optional[IntelCache] = None


def get_cache() -> IntelCache:
    global _cache
    if _cache is None:
        _cache = IntelCache(config.INTEL_CACHE_PATH, config.INTEL_CACHE_TTL_HOURS)
    return _cache


def set_cache(cache: IntelCache) -> None:
    """Тест болон Supabase хувилбарт cache-ийг солих."""
    global _cache
    _cache = cache


# ---------------------------------------------------------------------------
# Минутын хязгаар (VirusTotal: 4/мин) — хэтрэх гэж байвал API руу явуулахгүй
# ---------------------------------------------------------------------------


class RateLimiter:
    def __init__(self, per_minute: int):
        self.per_minute = per_minute
        self.calls: deque[float] = deque()
        self._lock = threading.Lock()

    def allow(self) -> bool:
        now = time.time()
        with self._lock:
            while self.calls and now - self.calls[0] > 60:
                self.calls.popleft()
            if len(self.calls) >= self.per_minute:
                return False
            self.calls.append(now)
            return True


VT_LIMITER = RateLimiter(4)


def _http() -> httpx.Client:
    return httpx.Client(timeout=config.INTEL_TIMEOUT)


# ---------------------------------------------------------------------------
# AbuseIPDB
# ---------------------------------------------------------------------------


def abuseipdb_reputation(score: int, total_reports: int, is_tor: bool, is_whitelisted: bool) -> str:
    if is_whitelisted:
        return "benign"
    if score >= 75:
        return "malicious"
    if score >= 25 or is_tor:
        return "suspicious"
    if total_reports == 0:
        return "unknown"  # мэдээлэл байхгүй гэдэг нь "аюулгүй" гэсэн үг биш
    return "benign"


def abuseipdb_check(ip: str, http: Optional[httpx.Client] = None) -> dict[str, Any]:
    cached = get_cache().get("ip", ip)
    if cached is not None:
        return {**cached, "cached": True}

    own = http is None
    http = http or _http()
    try:
        r = http.get(
            "https://api.abuseipdb.com/api/v2/check",
            params={"ipAddress": ip, "maxAgeInDays": 90},
            headers={"Key": config.ABUSEIPDB_API_KEY, "Accept": "application/json"},
        )
        if r.status_code == 429:
            return {"ip": ip, "error": "AbuseIPDB өдрийн хязгаарт хүрсэн", "source": "abuseipdb"}
        r.raise_for_status()
        d = r.json()["data"]
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        return {"ip": ip, "error": f"AbuseIPDB алдаа: {type(exc).__name__}", "source": "abuseipdb"}
    finally:
        if own:
            http.close()

    score = int(d.get("abuseConfidenceScore") or 0)
    result = {
        "ip": ip,
        "reputation": abuseipdb_reputation(score, int(d.get("totalReports") or 0),
                                           bool(d.get("isTor")), bool(d.get("isWhitelisted"))),
        "score": score,
        "total_reports": d.get("totalReports"),
        "is_tor": d.get("isTor"),
        "country": d.get("countryCode"),
        "isp": d.get("isp"),
        "usage_type": d.get("usageType"),
        "source": "abuseipdb",
    }
    get_cache().set("ip", ip, result)
    return result


# ---------------------------------------------------------------------------
# VirusTotal
# ---------------------------------------------------------------------------


def vt_verdict(stats: dict[str, int]) -> str:
    malicious = stats.get("malicious", 0)
    suspicious = stats.get("suspicious", 0)
    if malicious >= 5:
        return "malicious"
    if malicious >= 1 or suspicious >= 3:
        return "suspicious"
    if sum(stats.values()) == 0:
        return "unknown"
    return "benign"


def virustotal_lookup(file_hash: str, http: Optional[httpx.Client] = None) -> dict[str, Any]:
    cached = get_cache().get("hash", file_hash)
    if cached is not None:
        return {**cached, "cached": True}
    if not VT_LIMITER.allow():
        return {"hash": file_hash, "error": "VirusTotal минутын хязгаар (4/мин) — дараа дахин оролдоно уу",
                "source": "virustotal"}

    own = http is None
    http = http or _http()
    try:
        r = http.get(f"https://www.virustotal.com/api/v3/files/{file_hash}",
                     headers={"x-apikey": config.VT_API_KEY})
        if r.status_code == 404:
            result = {"hash": file_hash, "verdict": "unknown", "note": "VirusTotal-д олдсонгүй", "source": "virustotal"}
            get_cache().set("hash", file_hash, result)
            return result
        if r.status_code == 429:
            return {"hash": file_hash, "error": "VirusTotal хязгаарт хүрсэн", "source": "virustotal"}
        r.raise_for_status()
        attrs = r.json()["data"]["attributes"]
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        return {"hash": file_hash, "error": f"VirusTotal алдаа: {type(exc).__name__}", "source": "virustotal"}
    finally:
        if own:
            http.close()

    stats = attrs.get("last_analysis_stats") or {}
    total = sum(stats.values())
    result = {
        "hash": file_hash,
        "verdict": vt_verdict(stats),
        "detections": f"{stats.get('malicious', 0)}/{total}",
        "threat_label": (attrs.get("popular_threat_classification") or {}).get("suggested_threat_label"),
        "name": attrs.get("meaningful_name"),
        "source": "virustotal",
    }
    get_cache().set("hash", file_hash, result)
    return result


# ---------------------------------------------------------------------------
# Wazuh Indexer (host_timeline)
# ---------------------------------------------------------------------------


def wazuh_host_timeline(host: str, around: datetime, limit: int = 10,
                        http: Optional[httpx.Client] = None) -> dict[str, Any]:
    """Тухайн host дээр alert-аас өмнөх 24 цагт гарсан Wazuh alert-ууд."""
    query = {
        "size": limit,
        "sort": [{"timestamp": {"order": "desc"}}],
        "query": {"bool": {"filter": [
            {"term": {"agent.name": host}},
            {"range": {"timestamp": {
                "gte": (around - timedelta(hours=24)).isoformat(),
                "lte": (around + timedelta(minutes=5)).isoformat(),
            }}},
        ]}},
        "_source": ["timestamp", "rule.id", "rule.level", "rule.description", "rule.mitre.id",
                    "data.win.eventdata.commandLine", "data.win.eventdata.image", "data.srcip"],
    }
    own = http is None
    http = http or httpx.Client(timeout=config.INTEL_TIMEOUT, verify=config.WAZUH_INDEXER_VERIFY_TLS)
    try:
        r = http.post(f"{config.WAZUH_INDEXER_URL.rstrip('/')}/wazuh-alerts-*/_search", json=query,
                      auth=(config.WAZUH_INDEXER_USER, config.WAZUH_INDEXER_PASSWORD))
        r.raise_for_status()
        hits = r.json()["hits"]["hits"]
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        return {"host": host, "error": f"Wazuh Indexer алдаа: {type(exc).__name__}"}
    finally:
        if own:
            http.close()

    events = []
    for h in hits:
        s = h.get("_source", {})
        rule = s.get("rule", {})
        win = (s.get("data", {}).get("win") or {}).get("eventdata") or {}
        cmd = win.get("commandLine")
        events.append({
            "timestamp": s.get("timestamp"),
            "rule_id": rule.get("id"),
            "level": rule.get("level"),
            "description": rule.get("description"),
            "mitre": (rule.get("mitre") or {}).get("id"),
            "image": win.get("image"),
            "cmdline": cmd[:300] if isinstance(cmd, str) else None,
        })
    return {"host": host, "event_count": len(events), "events": events, "source": "wazuh-indexer"}
