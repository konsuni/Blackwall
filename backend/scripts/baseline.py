"""Baseline from the teacher's feedback: "Wazuh rule level >= 10 means attack".

No AI. Compare its numbers with batch_eval.py to show what the agent adds.

Input: a cases file in the same format as agent/eval/cases.json:
    [{"expected": "true_positive", "alert": {...}}, ...]
Rule level comes from alert.raw.rule.level (real Wazuh alerts). If missing, it is estimated
from severity (low=3, medium=7, high=10, critical=13) and the report says how many were estimated.

Usage (from backend/):
    python scripts/baseline.py ../agent/eval/cases.json
    python scripts/baseline.py data/cases.json --threshold 10 --out results/baseline.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from metrics import compute, print_report  # noqa: E402

SEVERITY_LEVEL = {"low": 3, "medium": 7, "high": 10, "critical": 13}


def rule_level(alert: dict) -> tuple[int, bool]:
    """(level, estimated?)"""
    raw = alert.get("raw") or {}
    rule = raw.get("rule") if isinstance(raw.get("rule"), dict) else {}
    level = rule.get("level", raw.get("rule_level"))
    if level is not None:
        try:
            return int(level), False
        except (TypeError, ValueError):
            pass
    return SEVERITY_LEVEL.get(alert.get("severity"), 0), True


def predict(alert: dict, threshold: int) -> str:
    return "true_positive" if rule_level(alert)[0] >= threshold else "false_positive"


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("cases")
    p.add_argument("--threshold", type=int, default=10)
    p.add_argument("--out")
    args = p.parse_args()

    cases = json.loads(Path(args.cases).read_text(encoding="utf-8"))
    rows, estimated = [], 0
    for c in cases:
        level, est = rule_level(c["alert"])
        estimated += est
        rows.append({"alert_id": c["alert"]["alert_id"], "expected": c["expected"], "rule_level": level,
                     "level_estimated": est, "got": predict(c["alert"], args.threshold)})

    m = compute([(r["expected"], r["got"]) for r in rows])
    print_report(f"Baseline: rule level >= {args.threshold}", m)
    if estimated:
        print(f"\nnote: {estimated}/{len(rows)} rule levels were estimated from severity (no raw.rule.level)")
    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(json.dumps({"metrics": m, "rows": rows}, indent=2), encoding="utf-8")
        print(f"saved {args.out}")


if __name__ == "__main__":
    main()
