"""Plan B data: turn OTRF Security-Datasets logs into alerts in the team schema.

Teacher's feedback: if the VMs are late, feed OTRF's ready-made JSON straight to the agent.
Datasets: https://github.com/OTRF/Security-Datasets (atomic/windows/...). Each download is a
.zip holding a JSON-lines file of Windows / Sysmon events.

Labelling (teacher's advice): don't label by time window alone. Use --match to keep only
events whose command line or image contains the test's process/command, and label those.
Run it again on a benign dataset (or with --label false_positive) for false positives.

Usage (from backend/):
    python scripts/load_otrf.py path/to/dataset.zip --mitre T1003.001 --label true_positive \\
        --match lsass --max 20 --out data/otrf_t1003.json
    python scripts/load_otrf.py data/otrf_t1003.json --post            # load into the backend
Combine several outputs into one cases file with:
    python scripts/load_otrf.py --merge data/otrf_*.json --out data/cases.json
"""

from __future__ import annotations

import argparse
import glob
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path
from typing import Any, Iterator, Optional

# Event IDs worth turning into alerts, with a rule name and a Wazuh-like level.
EVENTS: dict[int, tuple[str, int]] = {
    1: ("Sysmon - Process creation", 7),
    3: ("Sysmon - Network connection", 5),
    8: ("Sysmon - CreateRemoteThread", 12),
    10: ("Sysmon - Process access", 9),
    11: ("Sysmon - File created", 5),
    13: ("Sysmon - Registry value set", 6),
    4625: ("Windows - Logon failure", 5),
    4688: ("Windows - Process creation", 6),
    4698: ("Windows - Scheduled task created", 8),
    4720: ("Windows - User account created", 8),
}
SEVERITY = [(12, "critical"), (10, "high"), (6, "medium"), (0, "low")]


def read_events(path: Path) -> Iterator[dict[str, Any]]:
    """Yield events from a .zip, .json (array) or .json-lines file."""
    if path.suffix == ".zip":
        with zipfile.ZipFile(path) as z:
            for name in z.namelist():
                if name.endswith((".json", ".jsonl", ".log")):
                    yield from _parse(z.read(name).decode("utf-8", "replace"))
    else:
        yield from _parse(path.read_text(encoding="utf-8", errors="replace"))


def _parse(text: str) -> Iterator[dict[str, Any]]:
    text = text.strip()
    if text.startswith("["):
        yield from json.loads(text)
        return
    for line in text.splitlines():
        line = line.strip()
        if line:
            try:
                yield json.loads(line)
            except json.JSONDecodeError:
                continue


def _first(e: dict, *keys: str) -> Optional[str]:
    for k in keys:
        v = e.get(k)
        if v not in (None, "", "-"):
            return str(v)
    return None


def _hash(hashes: Optional[str]) -> Optional[str]:
    """Sysmon 'Hashes' looks like 'SHA1=..,MD5=..,SHA256=..'. Prefer SHA256."""
    if not hashes:
        return None
    found = dict(re.findall(r"(SHA256|SHA1|MD5)=([0-9A-Fa-f]+)", hashes))
    for k in ("SHA256", "SHA1", "MD5"):
        if k in found:
            return found[k].lower()
    return None


def _name(path: Optional[str]) -> Optional[str]:
    return re.split(r"[\\/]", path)[-1] if path else None


def to_alert(e: dict[str, Any], mitre: Optional[str], source_file: str) -> Optional[dict[str, Any]]:
    try:
        eid = int(e.get("EventID") or e.get("event_id") or 0)
    except (TypeError, ValueError):
        return None
    if eid not in EVENTS:
        return None
    rule_name, level = EVENTS[eid]
    image = _first(e, "Image", "NewProcessName", "SourceImage")
    cmd = _first(e, "CommandLine", "ProcessCommandLine")
    if eid == 10:  # process access: say what was accessed (lsass is the classic credential dump)
        cmd = cmd or f"{_name(image)} accessed {_first(e, 'TargetImage')} (GrantedAccess {_first(e, 'GrantedAccess')})"
        if "lsass" in (_first(e, "TargetImage") or "").lower():
            rule_name, level = "Sysmon - LSASS process access", 12
    ts = _first(e, "@timestamp", "TimeCreated", "EventTime", "UtcTime") or "1970-01-01T00:00:00Z"
    ts = ts.replace(" ", "T") if "T" not in ts else ts
    ts = ts if re.search(r"(Z|[+-]\d\d:?\d\d)$", ts) else ts + "Z"
    key = json.dumps(e, sort_keys=True, default=str)
    return {
        "alert_id": "otrf-" + hashlib.sha1(key.encode()).hexdigest()[:16],
        "timestamp": ts,
        "source": "otrf",
        "rule_id": f"otrf-{eid}",
        "rule_name": rule_name,
        "severity": next(s for lvl, s in SEVERITY if level >= lvl),
        "mitre_technique": mitre,
        "host": {"name": _first(e, "Hostname", "Computer", "host") or "unknown-host",
                 "ip": _first(e, "SourceIp") if eid == 3 else None},
        "user": _first(e, "User", "TargetUserName", "SubjectUserName"),
        "process": {"name": _name(image), "cmdline": cmd, "parent": _name(_first(e, "ParentImage", "ParentProcessName"))},
        "network": {"src_ip": _first(e, "SourceIp", "IpAddress"), "dst_ip": _first(e, "DestinationIp")},
        "file_hash": _hash(_first(e, "Hashes")),
        "count": 1,
        "raw": {"rule": {"level": level}, "event_id": eid, "dataset": source_file},
    }


def convert(path: Path, mitre: Optional[str], label: str, match: Optional[str], limit: int) -> list[dict]:
    cases, seen = [], set()
    for e in read_events(path):
        a = to_alert(e, mitre, path.name)
        if not a or a["alert_id"] in seen:
            continue
        if match:
            hay = " ".join(filter(None, [a["process"]["cmdline"], a["process"]["name"], str(e.get("TargetImage", ""))]))
            if match.lower() not in hay.lower():
                continue
        seen.add(a["alert_id"])
        cases.append({"expected": label, "alert": a})
        if len(cases) >= limit:
            break
    return cases


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("inputs", nargs="*")
    p.add_argument("--mitre", help="ATT&CK ID of the dataset, e.g. T1003.001")
    p.add_argument("--label", choices=["true_positive", "false_positive"], default="true_positive")
    p.add_argument("--match", help="keep only events whose cmdline/image contains this text")
    p.add_argument("--max", type=int, default=25)
    p.add_argument("--out")
    p.add_argument("--merge", nargs="+", help="merge cases files (globs ok) into --out")
    p.add_argument("--post", action="store_true", help="POST the cases file(s) to the backend")
    p.add_argument("--backend", default="http://127.0.0.1:8001")
    args = p.parse_args()

    if args.merge:
        files = sorted({f for g in args.merge for f in glob.glob(g)})
        merged = [c for f in files for c in json.loads(Path(f).read_text(encoding="utf-8"))]
        Path(args.out).write_text(json.dumps(merged, indent=2), encoding="utf-8")
        tp = sum(c["expected"] == "true_positive" for c in merged)
        print(f"merged {len(files)} files -> {len(merged)} cases ({tp} true_positive, {len(merged) - tp} false_positive)")
        return

    if args.post:
        import httpx

        for f in args.inputs:
            cases = json.loads(Path(f).read_text(encoding="utf-8"))
            r = httpx.post(f"{args.backend}/alerts", json=[{**c["alert"], "label": c["expected"]} for c in cases],
                           timeout=60)
            r.raise_for_status()
            print(f"{f}: stored {r.json()['stored']} alerts")
        return

    if not args.inputs or not args.out:
        sys.exit("give an input file and --out (see the docstring)")
    cases = [c for f in args.inputs for c in convert(Path(f), args.mitre, args.label, args.match, args.max)]
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(cases, indent=2), encoding="utf-8")
    print(f"wrote {len(cases)} alerts to {args.out}")


if __name__ == "__main__":
    main()
