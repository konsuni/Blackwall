"""Үнэлгээний метрик ба baseline-ийн тооцоолол."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "eval"))

from baseline import predict, rule_level  # noqa: E402
from metrics import classification_metrics, consistency, latency_tokens  # noqa: E402

TP, FP, NH = "true_positive", "false_positive", "needs_human"


def test_precision_recall_and_missed():
    pairs = [(TP, TP), (TP, TP), (TP, NH), (TP, FP), (FP, FP), (FP, TP), (NH, NH)]
    m = classification_metrics(pairs)
    assert m["tp_precision"] == 2 / 3      # TP гэж таамагласан 3-аас 2 нь зөв
    assert m["tp_recall"] == 2 / 4         # жинхэнэ 4 халдлагаас 2-ыг TP гэж олсон
    assert m["missed_attacks"] == 1        # TP -> FP
    assert m["attack_not_closed_rate"] == 3 / 4
    assert m["needs_human_rate"] == 2 / 7
    assert m["confusion"][FP][TP] == 1


def test_no_predictions_gives_none():
    m = classification_metrics([(FP, FP)])
    assert m["tp_precision"] is None and m["tp_recall"] is None


def test_consistency():
    runs = [{"a": TP, "b": FP, "c": NH}, {"a": TP, "b": TP, "c": NH}, {"a": TP, "b": FP, "c": NH}]
    assert consistency(runs) == 2 / 3
    assert consistency(runs[:1]) is None


def test_latency_tokens():
    rows = [{"duration_ms": d, "input_tokens": 100, "output_tokens": 10, "tool_calls": 2} for d in range(1000, 21000, 1000)]
    p = latency_tokens(rows)
    assert p["avg_ms"] == 10500 and p["p95_ms"] == 19000 and p["avg_input_tokens"] == 100


def test_baseline_rule_level():
    a = {"severity": "low", "raw": {"rule": {"level": 12}}}
    assert rule_level(a) == (12, True) and predict(a) == TP
    b = {"severity": "high", "raw": {}}
    assert rule_level(b) == (10, False) and predict(b) == TP     # severity-ээс тооцсон
    assert predict({"severity": "medium", "raw": {"level": 7}}) == FP
