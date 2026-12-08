"""AbuseIPDB / VirusTotal / Wazuh Indexer холболт ба cache — хуурамч HTTP хариугаар (key хэрэггүй)."""

from datetime import datetime, timezone

import httpx
import pytest

import config
import intel
import tools


@pytest.fixture(autouse=True)
def fresh_cache():
    intel.set_cache(intel.IntelCache(":memory:", ttl_hours=24))
    intel.VT_LIMITER.calls.clear()
    yield


def mock_http(handler, seen=None):
    def wrapped(request):
        if seen is not None:
            seen.append(request)
        return handler(request)
    return httpx.Client(transport=httpx.MockTransport(wrapped))


def abuse_reply(score, reports=10, tor=False):
    return lambda req: httpx.Response(200, json={"data": {
        "abuseConfidenceScore": score, "totalReports": reports, "isTor": tor, "isWhitelisted": False,
        "countryCode": "NL", "isp": "Example ISP", "usageType": "Data Center",
    }})


@pytest.mark.parametrize("score,reports,tor,expected", [
    (95, 40, False, "malicious"), (40, 5, False, "suspicious"), (0, 0, True, "suspicious"),
    (0, 0, False, "unknown"), (5, 2, False, "benign"),
])
def test_abuseipdb_mapping(score, reports, tor, expected):
    r = intel.abuseipdb_check("185.1.2.3", http=mock_http(abuse_reply(score, reports, tor)))
    assert r["reputation"] == expected and r["source"] == "abuseipdb"


def test_abuseipdb_is_cached():
    seen = []
    http = mock_http(abuse_reply(90), seen)
    first = intel.abuseipdb_check("185.1.2.3", http=http)
    second = intel.abuseipdb_check("185.1.2.3", http=http)
    assert len(seen) == 1  # хоёр дахь удаа API руу явсангүй
    assert second["cached"] and second["reputation"] == first["reputation"]
    assert seen[0].headers["Key"] == config.ABUSEIPDB_API_KEY


def test_abuseipdb_rate_limit_is_not_cached():
    seen = []
    http = mock_http(lambda r: httpx.Response(429), seen)
    assert "error" in intel.abuseipdb_check("185.1.2.3", http=http)
    assert "error" in intel.abuseipdb_check("185.1.2.3", http=http)
    assert len(seen) == 2


def vt_reply(malicious, suspicious=0, harmless=60):
    return lambda req: httpx.Response(200, json={"data": {"attributes": {
        "last_analysis_stats": {"malicious": malicious, "suspicious": suspicious, "harmless": harmless, "undetected": 5},
        "popular_threat_classification": {"suggested_threat_label": "trojan.cobaltstrike"},
        "meaningful_name": "invoice.exe",
    }}})


H = "a" * 64


def test_virustotal_verdicts():
    assert intel.virustotal_lookup(H, http=mock_http(vt_reply(40)))["verdict"] == "malicious"
    intel.set_cache(intel.IntelCache(":memory:", 24))
    assert intel.virustotal_lookup(H, http=mock_http(vt_reply(1)))["verdict"] == "suspicious"
    intel.set_cache(intel.IntelCache(":memory:", 24))
    assert intel.virustotal_lookup(H, http=mock_http(vt_reply(0)))["verdict"] == "benign"


def test_virustotal_not_found_is_unknown_and_cached():
    seen = []
    http = mock_http(lambda r: httpx.Response(404), seen)
    assert intel.virustotal_lookup(H, http=http)["verdict"] == "unknown"
    intel.virustotal_lookup(H, http=http)
    assert len(seen) == 1


def test_virustotal_minute_limit():
    seen = []
    http = mock_http(vt_reply(0), seen)
    for i in range(4):
        intel.virustotal_lookup(f"{i:064x}", http=http)
    r = intel.virustotal_lookup("f" * 64, http=http)
    assert "4/мин" in r["error"] and len(seen) == 4


def test_wazuh_timeline_parsing(monkeypatch):
    monkeypatch.setattr(config, "WAZUH_INDEXER_URL", "https://wazuh.lab:9200")
    seen = []

    def handler(req):
        return httpx.Response(200, json={"hits": {"hits": [{"_source": {
            "timestamp": "2026-12-10T08:10:00Z",
            "rule": {"id": "92200", "level": 12, "description": "LSASS access", "mitre": {"id": ["T1003.001"]}},
            "data": {"win": {"eventdata": {"commandLine": "x" * 500, "image": "C:\\procdump.exe"}}},
        }}]}})

    r = intel.wazuh_host_timeline("win-victim-01", datetime(2026, 12, 10, 8, 15, tzinfo=timezone.utc),
                                  http=mock_http(handler, seen))
    assert r["event_count"] == 1 and r["events"][0]["level"] == 12
    assert len(r["events"][0]["cmdline"]) == 300
    assert seen[0].url.path == "/wazuh-alerts-*/_search"


def test_tools_route_to_live_apis_when_keys_set(monkeypatch, sample_alert):
    monkeypatch.setattr(config, "INTEL_MODE", "auto")
    monkeypatch.setattr(config, "ABUSEIPDB_API_KEY", "k1")
    monkeypatch.setattr(config, "VT_API_KEY", "k2")
    monkeypatch.setattr(intel, "abuseipdb_check", lambda ip: {"ip": ip, "reputation": "malicious", "source": "abuseipdb"})
    monkeypatch.setattr(intel, "virustotal_lookup", lambda h: {"hash": h, "verdict": "benign", "source": "virustotal"})

    assert tools.ip_reputation("185.1.2.3")["source"] == "abuseipdb"
    assert tools.ip_reputation("10.0.0.5")["reputation"] == "internal"  # дотоод IP-г API руу явуулахгүй
    assert tools.hash_lookup(H)["source"] == "virustotal"


def test_mock_mode_ignores_keys(monkeypatch):
    monkeypatch.setattr(config, "INTEL_MODE", "mock")
    monkeypatch.setattr(config, "ABUSEIPDB_API_KEY", "k1")
    assert tools.ip_reputation("203.0.113.66")["source"] == "mock-threat-intel"
