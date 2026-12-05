"""Агентын чанарыг шошготой alert-уудаар хэмжиж, baseline-тэй харьцуулна.

Гаргах үр дүн (багшийн шаардлага):
  - 3 ангийн confusion matrix, true_positive-ийн Precision/Recall, needs_human хувь
  - Давтан ажиллуулахад тогтвортой байдал (--runs 3)
  - Дундаж/p95 хугацаа, токен
  - Baseline («rule level >= 10 бол халдлага»)-тэй харьцуулсан хүснэгт
  - eval/results.json (дэлгэрэнгүй) ба eval/results.md (слайд/тайланд)

AGENT_PROVIDER=ollama бол үнэгүй. claude/gemini бол API-г бодитоор дуудна (зардалтай).

Ажиллуулах (agent/ хавтсаас):
    python eval/run_eval.py                      # нэг удаа
    python eval/run_eval.py --runs 3             # тогтвортой байдал шалгах
    python eval/run_eval.py --only eval-01 eval-13
    python eval/run_eval.py --intel live         # жинхэнэ AbuseIPDB/VirusTotal (лабын бодит alert-д)
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "eval"))

import config  # noqa: E402
from agent import run_agent  # noqa: E402
from baseline import THRESHOLD, run as run_baseline  # noqa: E402
from metrics import classification_metrics, confusion_table, consistency, latency_tokens, pct  # noqa: E402
from schemas import Alert  # noqa: E402
from tools import RECENT_ALERTS, record_alert  # noqa: E402


def run_once(cases: list[dict], run_no: int) -> list[dict]:
    rows = []
    for c in cases:
        alert = Alert.model_validate(c["alert"])
        # Тохиолдол бүр бие даасан: өмнөх кейсийн alert host_timeline-аар орж ирэхгүй.
        RECENT_ALERTS.clear()
        for rel in c.get("related", []):
            record_alert(Alert.model_validate(rel))
        record_alert(alert)
        v = run_agent(alert)
        ok = v.verdict == c["expected"]
        rows.append({
            "run": run_no, "alert_id": alert.alert_id, "expected": c["expected"], "got": v.verdict, "ok": ok,
            "confidence": v.confidence, "tool_calls": v.tool_calls, "duration_ms": v.duration_ms,
            "model": v.model, "input_tokens": v.input_tokens, "output_tokens": v.output_tokens,
            "actions": [a.model_dump() for a in v.proposed_actions], "summary": v.summary, "reasoning": v.reasoning,
        })
        print(f"  {'OK ' if ok else 'BAD'} {alert.alert_id:8} expected={c['expected']:14} got={v.verdict:14} "
              f"conf={v.confidence:.2f} tools={v.tool_calls} tok={v.input_tokens}/{v.output_tokens} {v.duration_ms}ms")
    return rows


def comparison_rows(agent_m: dict, base_m: dict) -> list[tuple[str, str, str]]:
    return [
        ("Accuracy", pct(agent_m["accuracy"]), pct(base_m["accuracy"])),
        ("TP Precision", pct(agent_m["tp_precision"]), pct(base_m["tp_precision"])),
        ("**TP Recall**", pct(agent_m["tp_recall"]), pct(base_m["tp_recall"])),
        ("Алгассан халдлага (TP→FP)", str(agent_m["missed_attacks"]), str(base_m["missed_attacks"])),
        ("Халдлага хаагдаагүй (TP эсвэл NH)", pct(agent_m["attack_not_closed_rate"]), pct(base_m["attack_not_closed_rate"])),
        ("needs_human хувь", pct(agent_m["needs_human_rate"]), "— (ангилах боломжгүй)"),
    ]


def write_markdown(path: Path, meta: dict, agent_m: dict, base_m: dict, perf: dict, cons: float | None,
                   runs: int) -> None:
    m = agent_m["confusion"]
    labels = ["true_positive", "false_positive", "needs_human"]
    lines = [
        "# Агентын үнэлгээний үр дүн", "",
        f"- Огноо: {meta['date']}",
        f"- Загвар: `{meta['model']}` ({meta['provider']}), threat intel: {meta['intel']}",
        f"- Alert: {agent_m['n']} (true_positive {sum(m['true_positive'].values())}), давталт: {runs}",
        f"- Baseline: Wazuh rule level ≥ {THRESHOLD} → true_positive", "",
        "## Агент ба baseline", "", "| Метрик | AI агент | Baseline |", "|---|---|---|",
        *[f"| {a} | {b} | {c} |" for a, b, c in comparison_rows(agent_m, base_m)], "",
        "## Confusion matrix (агент, 1-р ажиллалт)", "",
        "| жинхэнэ \\ таамаг | true_positive | false_positive | needs_human |", "|---|---|---|---|",
        *[f"| {e} | " + " | ".join(str(m[e][g]) for g in labels) + " |" for e in labels], "",
        "## Гүйцэтгэл", "",
        f"- Дундаж хугацаа: {perf['avg_ms'] / 1000:.1f} сек (p95 {perf['p95_ms'] / 1000:.1f} сек)",
        f"- Дундаж токен: {perf['avg_input_tokens']:.0f} input / {perf['avg_output_tokens']:.0f} output",
        f"- Дундаж tool дуудлага: {perf['avg_tool_calls']:.1f}",
        f"- Тогтвортой байдал ({runs} давталт): {pct(cons) if cons is not None else '— (--runs 3 гэж ажиллуулна)'}",
    ]
    if base_m.get("estimated_levels"):
        lines += ["", f"> ⚠️ Baseline: {base_m['estimated_levels']} alert-д Wazuh rule level байгаагүй тул "
                      "severity-ээс ойролцоогоор тооцсон. Бодит харьцуулалтад `raw.rule.level` хэрэгтэй."]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows console дээр кирилл үсэг
    p = argparse.ArgumentParser()
    p.add_argument("--cases", default=str(ROOT / "eval" / "cases.json"))
    p.add_argument("--only", nargs="*", help="Зөвхөн эдгээр alert_id-г ажиллуулах")
    p.add_argument("--runs", type=int, default=1, help="Давтан ажиллуулах тоо (тогтвортой байдал: 3)")
    p.add_argument("--intel", choices=["mock", "live"], default="mock",
                   help="mock: зохиомол IP/hash-д (анхдагч). live: жинхэнэ AbuseIPDB/VirusTotal")
    p.add_argument("--out", default=str(ROOT / "eval" / "results.json"))
    args = p.parse_args()

    if config.AGENT_MODE != "llm":
        sys.exit("AGENT_MODE=llm биш. Үнэлгээ LLM горимд л утгатай.")
    config.INTEL_MODE = "mock" if args.intel == "mock" else "auto"
    print(f"Provider: {config.PROVIDER}, model: {config.active_model()}, intel: {args.intel}\n")

    cases = json.loads(Path(args.cases).read_text(encoding="utf-8"))
    if args.only:
        cases = [c for c in cases if c["alert"]["alert_id"] in args.only]

    all_rows: list[dict] = []
    for run_no in range(1, args.runs + 1):
        print(f"--- Ажиллалт {run_no}/{args.runs} ---")
        all_rows += run_once(cases, run_no)

    first = [r for r in all_rows if r["run"] == 1]
    agent_m = classification_metrics([(r["expected"], r["got"]) for r in first])
    base_m = run_baseline(cases)
    perf = latency_tokens(all_rows)
    cons = consistency([{r["alert_id"]: r["got"] for r in all_rows if r["run"] == k}
                        for k in range(1, args.runs + 1)])

    print("\n=== Агент ба baseline ===")
    for name, a, b in comparison_rows(agent_m, base_m):
        print(f"  {name.replace('*', ''):34} агент {a:>6}   baseline {b}")
    print("\nConfusion matrix (агент, 1-р ажиллалт):")
    print(confusion_table(agent_m["confusion"]))
    print(f"\nДундаж хугацаа {perf['avg_ms'] / 1000:.1f} сек (p95 {perf['p95_ms'] / 1000:.1f}) · "
          f"токен {perf['avg_input_tokens']:.0f}/{perf['avg_output_tokens']:.0f} · tool {perf['avg_tool_calls']:.1f}")
    over = sum(r["duration_ms"] > config.TIME_BUDGET * 1000 for r in all_rows)
    print(f"{config.TIME_BUDGET:.0f} сек-ээс удсан: {over}/{len(all_rows)}")
    if cons is not None:
        print(f"Тогтвортой байдал ({args.runs} давталт): {pct(cons)}")
    if base_m["estimated_levels"]:
        print(f"⚠️ Baseline: {base_m['estimated_levels']} alert-д rule level байгаагүй — severity-ээс тооцсон.")

    out = Path(args.out)
    meta = {"date": datetime.now().strftime("%Y-%m-%d %H:%M"), "provider": config.PROVIDER,
            "model": config.active_model(), "intel": args.intel}
    out.write_text(json.dumps({"meta": meta, "agent": agent_m, "baseline": base_m, "performance": perf,
                               "consistency": cons, "rows": all_rows}, ensure_ascii=False, indent=2),
                   encoding="utf-8")
    md = out.with_suffix(".md")
    write_markdown(md, meta, agent_m, base_m, perf, cons, args.runs)
    print(f"\nДэлгэрэнгүй: {out}\nТайлан:      {md}")


if __name__ == "__main__":
    main()
