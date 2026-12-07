"""Run the agent over the labelled test set through the backend, N times per alert.

Teacher's feedback: temperature=0, repeat 3 times to check consistency, record latency
and token cost. (temperature is set in the agent; this script measures the result.)

Everything is saved to Supabase too (verdicts.run_id), so the dashboard can show it.

Usage (from backend/, with the backend on :8001 and the agent on :8000):
    python scripts/batch_eval.py ../agent/eval/cases.json --runs 3
    python scripts/batch_eval.py data/cases.json --runs 3 --out results/agent.json
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import uuid
from collections import Counter
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from metrics import compute, print_report  # noqa: E402


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("cases")
    p.add_argument("--backend", default="http://127.0.0.1:8001")
    p.add_argument("--runs", type=int, default=3)
    p.add_argument("--out", default="results/agent.json")
    args = p.parse_args()

    cases = json.loads(Path(args.cases).read_text(encoding="utf-8"))
    run_id = f"eval-{uuid.uuid4().hex[:8]}"
    api = httpx.Client(base_url=args.backend, timeout=600)

    # 1. store alerts with their labels
    api.post("/alerts", json=[{**c["alert"], "label": c["expected"]} for c in cases]).raise_for_status()

    # 2. triage each alert N times
    rows = []
    for c in cases:
        aid = c["alert"]["alert_id"]
        for i in range(args.runs):
            r = api.post(f"/alerts/{aid}/triage", params={"run_id": run_id, "create_actions": "false"})
            if r.status_code != 200:
                print(f"  {aid} run {i + 1}: ERROR {r.status_code}")
                rows.append({"alert_id": aid, "run": i + 1, "expected": c["expected"], "got": None})
                continue
            v = r.json()["verdict"]
            rows.append({"alert_id": aid, "run": i + 1, "expected": c["expected"], "got": v["verdict"],
                         "confidence": v["confidence"], "latency_ms": r.json()["latency_ms"],
                         "input_tokens": v["input_tokens"], "output_tokens": v["output_tokens"],
                         "tool_calls": v["tool_calls"], "model": v["model"]})
            print(f"  {aid} run {i + 1}: {v['verdict']:<15} (expected {c['expected']})")

    ok = [r for r in rows if r["got"]]
    # Metrics on run 1, so the numbers compare 1:1 with the baseline.
    m = compute([(r["expected"], r["got"]) for r in ok if r["run"] == 1])
    print_report(f"Agent, run 1 of {args.runs} [{run_id}]", m)

    # Consistency: share of alerts whose verdict was identical in every run.
    by_alert: dict[str, list[str]] = {}
    for r in ok:
        by_alert.setdefault(r["alert_id"], []).append(r["got"])
    stable = sum(1 for v in by_alert.values() if len(v) == args.runs and len(set(v)) == 1)
    lat = [r["latency_ms"] for r in ok]
    toks = [r["input_tokens"] + r["output_tokens"] for r in ok]
    extra = {
        "run_id": run_id,
        "runs": args.runs,
        "errors": len(rows) - len(ok),
        "consistency": round(stable / len(by_alert), 3) if by_alert else None,
        "latency_ms_avg": int(statistics.mean(lat)) if lat else None,
        "latency_ms_p95": int(sorted(lat)[int(0.95 * (len(lat) - 1))]) if lat else None,
        "tokens_avg": int(statistics.mean(toks)) if toks else None,
        "models": dict(Counter(r["model"] for r in ok)),
    }
    print(f"\nconsistency ({args.runs} runs)  {extra['consistency']}")
    print(f"latency avg / p95         {extra['latency_ms_avg']} / {extra['latency_ms_p95']} ms")
    print(f"tokens per alert (avg)    {extra['tokens_avg']}")
    print(f"errors                    {extra['errors']}")

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps({"metrics": m, **extra, "rows": rows}, indent=2), encoding="utf-8")
    print(f"saved {args.out}")


if __name__ == "__main__":
    main()
