"""Evaluation metrics shared by baseline.py and batch_eval.py.

Ground truth and predictions both use three classes (true_positive / false_positive /
needs_human); lab data is normally only the first two. Teacher asked for: 3-class confusion matrix, precision and recall for
true_positive (recall matters most: a missed attack is the worst outcome), and the share
sent to needs_human.
"""

from __future__ import annotations

from collections import Counter

EXPECTED = ["true_positive", "false_positive", "needs_human"]
PREDICTED = ["true_positive", "false_positive", "needs_human"]


def compute(pairs: list[tuple[str, str]]) -> dict:
    """pairs = [(expected, predicted), ...]"""
    cm = Counter(pairs)
    n = len(pairs)
    tp = cm[("true_positive", "true_positive")]
    pred_tp = sum(cm[(e, "true_positive")] for e in EXPECTED)
    real_tp = sum(cm[("true_positive", p)] for p in PREDICTED)
    escalated_tp = cm[("true_positive", "needs_human")]
    missed = cm[("true_positive", "false_positive")]  # the dangerous one: attack closed as noise
    needs_human = sum(cm[(e, "needs_human")] for e in EXPECTED)
    correct = sum(cm[(c, c)] for c in EXPECTED)

    def ratio(a: int, b: int):
        return round(a / b, 3) if b else None

    return {
        "n": n,
        "accuracy": ratio(correct, n),
        "precision_tp": ratio(tp, pred_tp),
        "recall_tp": ratio(tp, real_tp),
        # Attacks that were either caught or handed to a human, i.e. not silently closed.
        "recall_tp_incl_escalated": ratio(tp + escalated_tp, real_tp),
        "missed_attacks": missed,
        "needs_human_rate": ratio(needs_human, n),
        "confusion": {e: {p: cm[(e, p)] for p in PREDICTED} for e in EXPECTED},
    }


def print_report(title: str, m: dict) -> None:
    print(f"\n=== {title} ({m['n']} alerts) ===")
    print("expected / predicted".ljust(22) + "".join(f"{p:>16}" for p in PREDICTED))
    for e in EXPECTED:
        if not any(m["confusion"][e].values()):
            continue
        print(f"{e:<22}" + "".join(f"{m['confusion'][e][p]:>16}" for p in PREDICTED))
    print(f"\naccuracy                  {m['accuracy']}")
    print(f"precision (true_positive) {m['precision_tp']}")
    print(f"recall (true_positive)    {m['recall_tp']}")
    print(f"recall incl. escalated    {m['recall_tp_incl_escalated']}")
    print(f"missed attacks (TP->FP)   {m['missed_attacks']}")
    print(f"needs_human rate          {m['needs_human_rate']}")
