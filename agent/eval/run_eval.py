"""Агентын чанарыг шошготой alert-уудаар хэмжинэ.

AGENT_PROVIDER=ollama бол үнэгүй (локал). AGENT_PROVIDER=claude бол Claude API-г
бодитоор дуудна (мөнгө зарцуулна).

Ажиллуулах (agent/ хавтсаас):
    python eval/run_eval.py
    python eval/run_eval.py --only eval-01 eval-11
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import config  # noqa: E402
from agent import run_agent  # noqa: E402
from schemas import Alert  # noqa: E402
from tools import RECENT_ALERTS, record_alert  # noqa: E402


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--cases", default=str(ROOT / "eval" / "cases.json"))
    p.add_argument("--only", nargs="*", help="Зөвхөн эдгээр alert_id-г ажиллуулах")
    p.add_argument("--out", default=str(ROOT / "eval" / "results.json"))
    args = p.parse_args()

    if config.AGENT_MODE != "llm":
        sys.exit("AGENT_MODE=llm биш. Үнэлгээ LLM горимд л утгатай.")
    print(f"Provider: {config.PROVIDER}, model: {config.active_model()}\n")

    cases = json.loads(Path(args.cases).read_text(encoding="utf-8"))
    if args.only:
        cases = [c for c in cases if c["alert"]["alert_id"] in args.only]

    rows, confusion = [], Counter()
    for c in cases:
        alert = Alert.model_validate(c["alert"])
        # Тохиолдол бүр бие даасан байх ёстой: өмнөх тохиолдлуудын alert
        # get_related_alerts-ээр орж ирж дүгнэлтэд нөлөөлөхгүйн тулд цэвэрлэнэ.
        # Холбоотой alert хэрэгтэй тохиолдолд cases.json-д "related" жагсаалт өгнө.
        RECENT_ALERTS.clear()
        for rel in c.get("related", []):
            record_alert(Alert.model_validate(rel))
        record_alert(alert)
        v = run_agent(alert)
        ok = v.verdict == c["expected"]
        confusion[(c["expected"], v.verdict)] += 1
        rows.append({"alert_id": alert.alert_id, "expected": c["expected"], "got": v.verdict, "ok": ok,
                     "confidence": v.confidence, "tool_calls": v.tool_calls, "duration_ms": v.duration_ms,
                     "model": v.model, "input_tokens": v.input_tokens, "output_tokens": v.output_tokens,
                     "actions": [a.model_dump() for a in v.proposed_actions], "summary": v.summary,
                     "reasoning": v.reasoning})
        print(f"{'OK ' if ok else 'BAD'} {alert.alert_id:8} expected={c['expected']:14} got={v.verdict:14} "
              f"conf={v.confidence:.2f} tools={v.tool_calls} tok={v.input_tokens}/{v.output_tokens} {v.duration_ms}ms")

    n = len(rows)
    if not n:
        return
    acc = sum(r["ok"] for r in rows) / n
    # Хамгийн аюултай алдаа: жинхэнэ халдлагыг false_positive гэж хаах.
    missed = confusion[("true_positive", "false_positive")]
    print("\n=== Дүн ===")
    print(f"Нарийвчлал (accuracy): {acc:.0%} ({sum(r['ok'] for r in rows)}/{n})")
    print(f"Алгассан халдлага (TP -> FP): {missed}")
    print(f"Дундаж хугацаа: {statistics.mean(r['duration_ms'] for r in rows):.0f} ms, "
          f"дундаж tool дуудлага: {statistics.mean(r['tool_calls'] for r in rows):.1f}")
    print(f"Дундаж токен: {statistics.mean(r['input_tokens'] for r in rows):.0f} input / "
          f"{statistics.mean(r['output_tokens'] for r in rows):.0f} output")
    over = sum(r["duration_ms"] > config.TIME_BUDGET * 1000 for r in rows)
    print(f"{config.TIME_BUDGET:.0f} сек-ээс удсан: {over}/{n}")
    print("Confusion (expected -> got):")
    for (e, g), k in sorted(confusion.items()):
        print(f"  {e:14} -> {g:14} {k}")

    Path(args.out).write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nДэлгэрэнгүй: {args.out}")


if __name__ == "__main__":
    main()
