"""Threat-intel lookups with a Supabase cache.

Free-tier limits: VirusTotal 4 requests/min and 500/day, AbuseIPDB 1,000/day.
Every result is cached in intel_cache, so the same IP or hash is never asked twice
within INTEL_CACHE_DAYS. Results use the same shape as the agent's mock tools
(agent/tools.py), so Member 3 can switch the agent to call these endpoints.
"""

from __future__ import annotations

import ipaddress
import re
import time
from collections import deque
from typing import Any

import httpx

from . import config

_vt_calls: deque[float] = deque()


def _vt_allowed() -> bool:
    now = time.monotonic()
    while _vt_calls and now - _vt_calls[0] > 60:
        _vt_calls.popleft()
    if len(_vt_calls) >= config.VT_PER_MINUTE:
        return False
    _vt_calls.append(now)
    return True


def _abuseipdb(ip: str) -> dict[str, Any]:
    r = httpx.get(
        "https://api.abuseipdb.com/api/v2/check",
        params={"ipAddress": ip, "maxAgeInDays": 90},
        headers={"Key": config.ABUSEIPDB_KEY, "Accept": "application/json"},
        timeout=15,
    )
    r.raise_for_status()
    d = r.json()["data"]
    score = int(d.get("abuseConfidenceScore") or 0)
    reports = int(d.get("totalReports") or 0)
    reputation = ("malicious" if score >= 75 else "suspicious" if score >= 25
                  else "benign" if reports else "unknown")
    return {"ip": ip, "reputation": reputation, "score": score, "reports": reports,
            "country": d.get("countryCode"), "isp": d.get("isp"), "tor": d.get("isTor", False),
            "source": "abuseipdb"}


def _virustotal(h: str) -> dict[str, Any]:
    r = httpx.get(f"https://www.virustotal.com/api/v3/files/{h}",
                  headers={"x-apikey": config.VIRUSTOTAL_KEY}, timeout=15)
    if r.status_code == 404:
        return {"hash": h, "verdict": "unknown", "note": "Not found on VirusTotal.", "source": "virustotal"}
    r.raise_for_status()
    attrs = r.json()["data"]["attributes"]
    stats = attrs.get("last_analysis_stats", {})
    bad = int(stats.get("malicious", 0))
    total = sum(int(v) for v in stats.values()) or 0
    verdict = "malicious" if bad >= 5 else "suspicious" if bad >= 1 else "benign"
    family = (attrs.get("popular_threat_classification") or {}).get("suggested_threat_label")
    return {"hash": h, "verdict": verdict, "detections": f"{bad}/{total}", "family": family,
            "source": "virustotal"}


def lookup_ip(store, ip: str) -> dict[str, Any]:
    try:
        addr = ipaddress.ip_address(ip.strip())
    except ValueError:
        return {"ip": ip, "error": "invalid IP address"}
    ip = str(addr)
    if addr.is_private or addr.is_loopback or addr.is_link_local:
        return {"ip": ip, "reputation": "internal", "note": "Internal address, external intel does not apply."}

    cached = store.cache_get("ip", ip, config.INTEL_CACHE_DAYS)
    if cached:
        return {**cached, "cached": True}
    if not config.ABUSEIPDB_KEY:
        return {"ip": ip, "reputation": "unknown", "note": "ABUSEIPDB_API_KEY not set.", "source": "none"}
    try:
        result = _abuseipdb(ip)
    except httpx.HTTPError as exc:
        return {"ip": ip, "error": f"abuseipdb: {exc}"}  # errors are not cached
    store.cache_put("ip", ip, "abuseipdb", result)
    return {**result, "cached": False}


def lookup_hash(store, file_hash: str) -> dict[str, Any]:
    h = file_hash.strip().lower()
    if not re.fullmatch(r"[0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64}", h):
        return {"hash": file_hash, "error": "not an MD5/SHA1/SHA256 hash"}

    cached = store.cache_get("hash", h, config.INTEL_CACHE_DAYS)
    if cached:
        return {**cached, "cached": True}
    if not config.VIRUSTOTAL_KEY:
        return {"hash": h, "verdict": "unknown", "note": "VIRUSTOTAL_API_KEY not set.", "source": "none"}
    if not _vt_allowed():
        return {"hash": h, "error": "rate_limited", "note": "VirusTotal free tier: 4 requests/min. Try again shortly."}
    try:
        result = _virustotal(h)
    except httpx.HTTPError as exc:
        return {"hash": h, "error": f"virustotal: {exc}"}
    store.cache_put("hash", h, "virustotal", result)
    return {**result, "cached": False}
