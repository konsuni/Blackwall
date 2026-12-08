"""Үнэлгээний метрикүүд (багшийн шаардлагын дагуу).

- 3 ангийн confusion matrix (true_positive / false_positive / needs_human)
- true_positive ангийн Precision ба Recall (Recall хамгийн чухал: халдлага алдахгүй байх)
- needs_human руу шилжүүлсэн хувь
- Давтан ажиллуулахад шийдвэр хэр тогтвортой вэ (consistency)
- Хугацаа, токен
"""

from __future__ import annotations

import statistics
from collections import Counter
from typing import Any, Iterable

LABELS = ["true_positive", "false_positive", "needs_human"]


def confusion(pairs: Iterable[tuple[str, str]]) -> dict[str, dict[str, int]]:
    """pairs: (жинхэнэ шошго, таамаг). Буцаах: matrix[жинхэнэ][таамаг]."""
    m = {e: {g: 0 for g in LABELS} for e in LABELS}
    for expected, got in pairs:
        m[expected][got] += 1
    return m


def _div(a: float, b: float) -> float | None:
    return a / b if b else None


def classification_metrics(pairs: list[tuple[str, str]]) -> dict[str, Any]:
    m = confusion(pairs)
    n = len(pairs)
    tp = m["true_positive"]["true_positive"]
    predicted_tp = sum(m[e]["true_positive"] for e in LABELS)
    actual_tp = sum(m["true_positive"].values())
    return {
        "n": n,
        "accuracy": _div(sum(m[l][l] for l in LABELS), n),
        "tp_precision": _div(tp, predicted_tp),
        "tp_recall": _div(tp, actual_tp),
        # Халдлагыг "аюулгүй" гэж хаасан тоо — хамгийн аюултай алдаа (False Negative).
        "missed_attacks": m["true_positive"]["false_positive"],
        # Халдлага хаагдаагүй хувь: true_positive эсвэл needs_human (хүн шалгана).
        "attack_not_closed_rate": _div(actual_tp - m["true_positive"]["false_positive"], actual_tp),
        "needs_human_rate": _div(sum(m[e]["needs_human"] for e in LABELS), n),
        "confusion": m,
    }


def consistency(runs: list[dict[str, str]]) -> float | None:
    """runs: [{alert_id: verdict}, ...]. Бүх ажиллалтад ижил шийдвэр гарсан alert-ын хувь."""
    if len(runs) < 2:
        return None
    ids = set(runs[0])
    same = sum(1 for i in ids if len({r.get(i) for r in runs}) == 1)
    return _div(same, len(ids))


def latency_tokens(rows: list[dict[str, Any]]) -> dict[str, Any]:
    durations = sorted(r["duration_ms"] for r in rows)
    p95 = durations[min(len(durations) - 1, int(round(0.95 * (len(durations) - 1))))] if durations else 0
    return {
        "avg_ms": statistics.mean(durations) if durations else 0,
        "p95_ms": p95,
        "avg_input_tokens": statistics.mean(r.get("input_tokens", 0) for r in rows) if rows else 0,
        "avg_output_tokens": statistics.mean(r.get("output_tokens", 0) for r in rows) if rows else 0,
        "avg_tool_calls": statistics.mean(r.get("tool_calls", 0) for r in rows) if rows else 0,
    }


def pct(x: float | None) -> str:
    return "—" if x is None else f"{x:.0%}"


def confusion_table(m: dict[str, dict[str, int]]) -> str:
    short = {"true_positive": "TP", "false_positive": "FP", "needs_human": "NH"}
    lines = ["жинхэнэ \\ таамаг   " + "  ".join(f"{short[g]:>4}" for g in LABELS)]
    for e in LABELS:
        lines.append(f"{e:18} " + "  ".join(f"{m[e][g]:>4}" for g in LABELS))
    return "\n".join(lines)


def verdict_counts(pairs: list[tuple[str, str]]) -> Counter:
    return Counter(g for _, g in pairs)
