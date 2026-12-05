"""Суурь үзүүлэлт (baseline): «Wazuh rule level >= 10 бол халдлага».

AI-гүй, энгийн дүрэм. AI агент үүнээс илүү сайн байгааг харуулахад ашиглана.

Rule level-ийг alert.raw-аас уншина: raw.rule.level, raw.rule_level эсвэл raw.level.
⚠️ Alert схемд level тусдаа талбар байхгүй — Гишүүн 2 normalizer-тээ
`raw.rule.level`-ийг үлдээх шаардлагатай. Байхгүй бол severity-ээс ойролцоогоор тооцно.

Ажиллуулах:  python eval/baseline.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "eval"))

from metrics import classification_metrics, confusion_table, pct  # noqa: E402

THRESHOLD = 10
# Level байхгүй үед ашиглах ойролцоо утга (Гишүүн 2-оос жинхэнэ level авах хүртэл).
SEVERITY_TO_LEVEL = {"low": 3, "medium": 7, "high": 10, "critical": 13}


def rule_level(alert: dict[str, Any]) -> tuple[int, bool]:
    """(level, жинхэнэ эсэх). raw-д байхгүй бол severity-ээс тооцоод False буцаана."""
    raw = alert.get("raw") or {}
    for value in ((raw.get("rule") or {}).get("level"), raw.get("rule_level"), raw.get("level")):
        if value is not None:
            return int(value), True
    return SEVERITY_TO_LEVEL[alert["severity"]], False


def predict(alert: dict[str, Any]) -> str:
    level, _ = rule_level(alert)
    return "true_positive" if level >= THRESHOLD else "false_positive"


def run(cases: list[dict[str, Any]]) -> dict[str, Any]:
    pairs = [(c["expected"], predict(c["alert"])) for c in cases]
    estimated = sum(1 for c in cases if not rule_level(c["alert"])[1])
    return {**classification_metrics(pairs), "estimated_levels": estimated,
            "predictions": {c["alert"]["alert_id"]: p for c, (_, p) in zip(cases, pairs)}}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows console дээр кирилл үсэг
    cases = json.loads((ROOT / "eval" / "cases.json").read_text(encoding="utf-8"))
    r = run(cases)
    print(f"Baseline: rule level >= {THRESHOLD} -> true_positive\n")
    print(f"Accuracy {pct(r['accuracy'])} · TP precision {pct(r['tp_precision'])} · TP recall {pct(r['tp_recall'])} · "
          f"алгассан халдлага {r['missed_attacks']}")
    print(confusion_table(r["confusion"]))
    if r["estimated_levels"]:
        print(f"\n⚠️ {r['estimated_levels']} alert-д rule level байгаагүй — severity-ээс тооцсон.")


if __name__ == "__main__":
    main()
