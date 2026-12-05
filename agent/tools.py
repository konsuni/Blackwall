"""Агентын хэрэгслүүд (tools).

Агент эдгээрийг дуудаж alert-ийн талаар нэмэлт мэдээлэл цуглуулна.
Бүх хэрэгсэл зөвхөн УНШДАГ — систем дээр юу ч өөрчлөхгүй, команд ажиллуулахгүй.

Багийн гэрээгээр гурван үндсэн хэрэгсэл:
  ip_reputation  -> AbuseIPDB      (ABUSEIPDB_API_KEY байвал)
  hash_lookup    -> VirusTotal     (VT_API_KEY байвал)
  host_timeline  -> Wazuh Indexer  (WAZUH_INDEXER_URL байвал)
Key/хаяг байхгүй эсвэл AGENT_INTEL_MODE=mock үед доорх MOCK өгөгдлийг ашиглана
(eval/cases.json-ийн зохиомол IP-ууд үүн дээр тулгуурладаг).
"""

from __future__ import annotations

import base64
import binascii
import ipaddress
import json
import re
from collections import deque
from typing import Any, Callable

import config
import intel
from schemas import Alert

# ---------------------------------------------------------------------------
# Mock өгөгдөл
# ---------------------------------------------------------------------------

_IP_INTEL: dict[str, dict[str, Any]] = {
    # RFC 5737 TEST-NET хаягууд — зөвхөн туршилтын жишээ.
    "203.0.113.66": {"reputation": "malicious", "score": 95, "tags": ["c2", "cobalt-strike"], "country": "??"},
    "198.51.100.23": {"reputation": "malicious", "score": 88, "tags": ["bruteforce", "ssh-scanner"], "country": "??"},
    "192.0.2.10": {"reputation": "suspicious", "score": 55, "tags": ["tor-exit"], "country": "??"},
    "8.8.8.8": {"reputation": "benign", "score": 0, "tags": ["google-dns"], "country": "US"},
}

_HASH_INTEL: dict[str, dict[str, Any]] = {
    # EICAR тест файл
    "44d88612fea8a8f36de82e1278abb02f": {"verdict": "malicious", "detections": "62/70", "family": "EICAR-Test-File"},
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855": {
        "verdict": "benign", "detections": "0/70", "family": "empty-file",
    },
}

_MITRE: dict[str, dict[str, str]] = {
    "T1059.001": {"name": "Command and Scripting Interpreter: PowerShell", "tactic": "Execution",
                  "note": "Encoded/obfuscated PowerShell (-enc, IEX, DownloadString) нь халдлагад түгээмэл."},
    "T1110": {"name": "Brute Force", "tactic": "Credential Access",
              "note": "Олон удаагийн амжилтгүй нэвтрэлт; дараа нь амжилттай нэвтэрсэн эсэхийг шалга."},
    "T1003.001": {"name": "OS Credential Dumping: LSASS Memory", "tactic": "Credential Access",
                  "note": "mimikatz, procdump lsass — маш өндөр эрсдэлтэй."},
    "T1021.001": {"name": "Remote Services: Remote Desktop Protocol", "tactic": "Lateral Movement",
                  "note": "Ер бусын эх сурвалжаас RDP нэвтрэлт."},
    "T1078": {"name": "Valid Accounts", "tactic": "Defense Evasion / Persistence",
              "note": "Хулгайлсан хүчинтэй эрхээр нэвтрэх."},
    "T1486": {"name": "Data Encrypted for Impact", "tactic": "Impact",
              "note": "Ransomware шинж; vssadmin delete shadows ихэвчлэн дагалдана."},
    "T1490": {"name": "Inhibit System Recovery", "tactic": "Impact",
              "note": "Shadow copy устгах, backup идэвхгүй болгох."},
    "T1071": {"name": "Application Layer Protocol", "tactic": "Command and Control",
              "note": "HTTP/DNS-ээр C2 холболт."},
    "T1053.005": {"name": "Scheduled Task/Job: Scheduled Task", "tactic": "Persistence",
                  "note": "schtasks /create — persistence."},
    "T1547.001": {"name": "Registry Run Keys / Startup Folder", "tactic": "Persistence",
                  "note": "HKCU\\...\\Run түлхүүрт бичих."},
    "T1105": {"name": "Ingress Tool Transfer", "tactic": "Command and Control",
              "note": "certutil -urlcache, bitsadmin, Invoke-WebRequest-ээр файл татах."},
}

# Сүүлд ирсэн alert-ууд (холбоотой alert хайхад). Жинхэнэ системд Гишүүн 2-ын
# өгөгдлийн сангаас (Wazuh/Elastic) уншина.
RECENT_ALERTS: deque[Alert] = deque(maxlen=500)


def record_alert(alert: Alert) -> None:
    """Шинэ alert-ийг «сүүлийн alert»-ын жагсаалтад нэмнэ."""
    RECENT_ALERTS.append(alert)


# ---------------------------------------------------------------------------
# Хэрэгслийн хэрэгжүүлэлт
# ---------------------------------------------------------------------------

_SUSPICIOUS_PATTERNS: list[tuple[str, str]] = [
    (r"\s-(e|en|enc|enco|encod|encode|encodedcommand)\s", "encoded PowerShell command (-enc)"),
    (r"\biex\b|invoke-expression", "Invoke-Expression (IEX) — динамик код ажиллуулах"),
    (r"downloadstring|downloadfile|invoke-webrequest|\biwr\b|net\.webclient", "сүлжээнээс код/файл татах"),
    (r"-w(indowstyle)?\s+hidden|-nop\b|-noprofile|-exec(utionpolicy)?\s+bypass", "нуугдмал / хамгаалалт тойрох PowerShell флаг"),
    (r"mimikatz|sekurlsa|lsass", "credential dumping (mimikatz/lsass)"),
    (r"certutil.*-urlcache|bitsadmin.*/transfer", "LOLBin-ээр файл татах"),
    (r"vssadmin.*delete\s+shadows|wbadmin.*delete|bcdedit.*recoveryenabled\s+no", "сэргээх боломжийг устгах (ransomware шинж)"),
    (r"schtasks.*/create", "scheduled task үүсгэх (persistence)"),
    (r"reg(\.exe)?\s+add.*\\run\b", "Run registry түлхүүрт бичих (persistence)"),
    (r"frombase64string", "base64 payload задлах"),
]

_IEX = "Invoke-Expression (IEX) — динамик код ажиллуулах"
_DOWNLOAD = "сүлжээнээс код/файл татах"

# Хууль ёсны хэрэглээ бараг байдаггүй, ганцаараа хүчтэй нотолгоо болох шинжүүд.
CRITICAL_INDICATORS = {
    "credential dumping (mimikatz/lsass)",
    "LOLBin-ээр файл татах",
    "сэргээх боломжийг устгах (ransomware шинж)",
}

_ENC_ARG = re.compile(
    r"\s-(?:e|en|enc|enco|encod|encode|encodedcommand)\s+([A-Za-z0-9+/=]+)", re.IGNORECASE
)


def _decode_ps_base64(payload: str) -> str | None:
    """PowerShell -enc нь UTF-16LE base64. Таслагдсан payload-ыг ч хэсэгчлэн задална."""
    cleaned = re.sub(r"[^A-Za-z0-9+/]", "", payload)
    cleaned = cleaned[: len(cleaned) - len(cleaned) % 4]  # бүтэн 4-ийн блокууд
    if not cleaned:
        return None
    try:
        raw = base64.b64decode(cleaned)
    except (binascii.Error, ValueError):
        return None
    if len(raw) % 2:
        raw = raw[:-1]
    text = raw.decode("utf-16-le", errors="replace")
    return text or None


def analyze_command_line(cmdline: str) -> dict[str, Any]:
    """Командын мөрөнд сэжигтэй шинж хайж, -enc payload байвал задална."""
    result: dict[str, Any] = {"cmdline_length": len(cmdline)}

    decoded = None
    m = _ENC_ARG.search(" " + cmdline + " ")
    if m:
        decoded = _decode_ps_base64(m.group(1))
        result["decoded_payload"] = decoded
        if "..." in cmdline or "…" in cmdline:
            result["note"] = "Payload таслагдсан байж магадгүй — зөвхөн эхний хэсгийг задлав."

    haystack = (" " + cmdline + " " + (decoded or "") + " ").lower()
    indicators = [desc for pattern, desc in _SUSPICIOUS_PATTERNS if re.search(pattern, haystack)]
    result["indicators"] = indicators
    critical = [i for i in indicators if i in CRITICAL_INDICATORS]
    if _IEX in indicators and _DOWNLOAD in indicators:
        critical.append("download-and-execute (IEX + сүлжээнээс татах)")
    result["critical_indicators"] = critical
    result["risk"] = "critical" if critical else "high" if len(indicators) >= 2 else "medium" if indicators else "low"
    return result


def _live(key: str) -> bool:
    return config.INTEL_MODE != "mock" and bool(key)


def ip_reputation(ip: str) -> dict[str, Any]:
    """IP хаягийн нэр хүнд (AbuseIPDB эсвэл mock)."""
    try:
        addr = ipaddress.ip_address(ip.strip())
    except ValueError:
        return {"ip": ip, "error": "IP хаяг буруу форматтай"}

    if _live(config.ABUSEIPDB_API_KEY):
        if addr.is_private or addr.is_loopback or addr.is_link_local:
            return {"ip": ip, "reputation": "internal", "note": "Дотоод сүлжээний хаяг — гадны threat intel хамаарахгүй."}
        return intel.abuseipdb_check(str(addr))

    # Mock: intel-ийг эхэлж шалгана, учир нь Python TEST-NET хаягийг is_private гэж үздэг.
    mock = _IP_INTEL.get(str(addr))
    if mock:
        return {"ip": ip, **mock, "source": "mock-threat-intel"}

    if addr.is_private or addr.is_loopback or addr.is_link_local:
        return {"ip": ip, "reputation": "internal", "note": "Дотоод сүлжээний хаяг — гадны threat intel хамаарахгүй."}
    return {"ip": ip, "reputation": "unknown", "note": "Мэдээллийн санд олдсонгүй.", "source": "mock-threat-intel"}


def hash_lookup(file_hash: str) -> dict[str, Any]:
    """Файлын hash-ийг malware мэдээллийн сантай тулгана (VirusTotal эсвэл mock)."""
    h = file_hash.strip().lower()
    if not re.fullmatch(r"[0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64}", h):
        return {"hash": file_hash, "error": "MD5/SHA1/SHA256 hash биш байна"}
    if _live(config.VT_API_KEY):
        return intel.virustotal_lookup(h)
    mock = _HASH_INTEL.get(h)
    if mock:
        return {"hash": h, **mock, "source": "mock-hash-intel"}
    return {"hash": h, "verdict": "unknown", "note": "Мэдээллийн санд олдсонгүй.", "source": "mock-hash-intel"}


def get_mitre_technique(technique_id: str) -> dict[str, Any]:
    """MITRE ATT&CK техникийн товч тайлбар."""
    tid = technique_id.strip().upper()
    info = _MITRE.get(tid) or _MITRE.get(tid.split(".")[0])
    if info:
        return {"id": tid, **info}
    return {"id": tid, "error": "Энэ техник локал хүснэгтэд алга."}


def host_timeline(alert: Alert, host: str | None = None, user: str | None = None,
                  limit: int = 10) -> dict[str, Any]:
    """Ижил host (эсвэл user) дээр сүүлд гарсан бусад alert-ууд (Wazuh Indexer эсвэл санах ой)."""
    if not host and not user:
        return {"error": "host эсвэл user-ийн аль нэгийг өгнө үү."}
    if host and _live(config.WAZUH_INDEXER_URL):
        return intel.wazuh_host_timeline(host, alert.timestamp, limit=limit)
    current_alert_id = alert.alert_id
    limit = max(1, min(limit, 25))
    matches = []
    for a in reversed(RECENT_ALERTS):
        if a.alert_id == current_alert_id:
            continue
        if (host and a.host.name == host) or (user and a.user == user):
            matches.append({
                "alert_id": a.alert_id,
                "timestamp": a.timestamp.isoformat(),
                "rule_name": a.rule_name,
                "severity": a.severity,
                "mitre_technique": a.mitre_technique,
                "host": a.host.name,
                "user": a.user,
                "count": a.count,
            })
            if len(matches) >= limit:
                break
    return {"related_count": len(matches), "alerts": matches, "source": "local-memory"}


# ---------------------------------------------------------------------------
# Claude-д өгөх хэрэгслийн тодорхойлолт (strict JSON schema)
# ---------------------------------------------------------------------------

TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "name": "analyze_command_line",
        "description": (
            "Analyze a process command line for known-malicious indicators (encoded PowerShell, IEX, "
            "download cradles, credential dumping, LOLBins, shadow-copy deletion, persistence). "
            "Automatically decodes PowerShell -enc/-EncodedCommand base64 payloads. "
            "Use whenever the alert has a process command line."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {"cmdline": {"type": "string", "description": "The full command line from the alert."}},
            "required": ["cmdline"],
            "additionalProperties": False,
        },
    },
    {
        "name": "ip_reputation",
        "description": (
            "Look up the reputation of an external IP address in threat intelligence (AbuseIPDB). "
            "Returns malicious/suspicious/benign/internal/unknown. 'unknown' means no data, not safe."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {"ip": {"type": "string", "description": "IPv4 or IPv6 address."}},
            "required": ["ip"],
            "additionalProperties": False,
        },
    },
    {
        "name": "hash_lookup",
        "description": "Look up an MD5/SHA1/SHA256 file hash in VirusTotal (malicious/suspicious/benign/unknown).",
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {"file_hash": {"type": "string"}},
            "required": ["file_hash"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_mitre_technique",
        "description": "Get the name, tactic and analyst notes for a MITRE ATT&CK technique ID such as T1059.001.",
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {"technique_id": {"type": "string"}},
            "required": ["technique_id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "host_timeline",
        "description": (
            "List other alerts from the last 24 hours on the same host (or for the same user), to spot "
            "attack chains (e.g. brute force followed by a successful login, then lateral movement)."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "host": {"type": ["string", "null"], "description": "Host name to match, or null."},
                "user": {"type": ["string", "null"], "description": "User name to match, or null."},
            },
            "required": ["host", "user"],
            "additionalProperties": False,
        },
    },
]


def execute_tool(name: str, tool_input: dict[str, Any], alert: Alert) -> tuple[str, bool]:
    """Хэрэгслийг ажиллуулж (үр дүнгийн JSON, is_error) буцаана. Алдааг exception болгохгүй."""
    handlers: dict[str, Callable[..., dict[str, Any]]] = {
        "analyze_command_line": lambda i: analyze_command_line(i["cmdline"]),
        "ip_reputation": lambda i: ip_reputation(i["ip"]),
        "hash_lookup": lambda i: hash_lookup(i["file_hash"]),
        "get_mitre_technique": lambda i: get_mitre_technique(i["technique_id"]),
        "host_timeline": lambda i: host_timeline(alert, i.get("host"), i.get("user")),
    }
    handler = handlers.get(name)
    if handler is None:
        return json.dumps({"error": f"Үл мэдэгдэх хэрэгсэл: {name}"}), True
    try:
        result = handler(tool_input)
    except Exception as exc:  # хэрэгслийн алдаа агентыг унагаах ёсгүй
        return json.dumps({"error": f"{type(exc).__name__}: {exc}"}), True
    return json.dumps(result, ensure_ascii=False), "error" in result
