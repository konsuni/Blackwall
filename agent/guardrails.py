"""Хамгаалалтын давхарга (guardrails).

LLM-ийн гаргасан дүгнэлтийг Гишүүн 4, 5 рүү явуулахаас ӨМНӨ кодоор шалгана.
LLM-д бүрэн итгэхгүй: prompt injection эсвэл алдаатай хариу гарсан ч
энд хязгаарлагдана.
"""

from __future__ import annotations

from schemas import Alert, ProposedAction, Verdict
from tools import analyze_command_line, hash_lookup, ip_reputation

import config


def allowed_targets(alert: Alert) -> dict[str, set[str]]:
    """Үйлдэл бүрт зөвшөөрөгдөх target — зөвхөн тухайн alert-д байгаа объект."""

    def clean(*values: str | None) -> set[str]:
        return {v for v in values if v}

    return {
        "block_ip": clean(alert.network.src_ip, alert.network.dst_ip),
        "isolate_host": clean(alert.host.name, alert.host.ip),
        "kill_process": clean(alert.process.name),
    }


def strong_malicious_evidence(alert: Alert) -> list[str]:
    """Alert-аас кодоор шууд олсон хүчтэй хорлонтой нотолгоо.

    Загвар хэрэгсэл дуудсан эсэх, үр дүнг нь зөв уншсан эсэхээс үл хамааран ажиллана.
    """
    evidence: list[str] = []
    if alert.process.cmdline:
        for ind in analyze_command_line(alert.process.cmdline)["critical_indicators"]:
            evidence.append(f"командын мөр: {ind}")
    for ip in {alert.network.src_ip, alert.network.dst_ip} - {None}:
        if ip_reputation(ip).get("reputation") == "malicious":
            evidence.append(f"threat intel: {ip} malicious")
    if alert.file_hash and hash_lookup(alert.file_hash).get("verdict") == "malicious":
        evidence.append(f"threat intel: hash {alert.file_hash} malicious")
    return evidence


def suspicious_signals(alert: Alert) -> list[str]:
    """Хорлонтой гэж батлагдаагүй ч тайлбарлагдаагүй сэжигтэй шинж (жишээ нь Tor exit IP).

    Ийм alert-ийг загвар ганцаараа false positive гэж хаахгүй — хүн шийднэ.
    """
    signals = [
        f"threat intel: {ip} suspicious"
        for ip in sorted({alert.network.src_ip, alert.network.dst_ip} - {None})
        if ip_reputation(ip).get("reputation") == "suspicious"
    ]
    if alert.file_hash and hash_lookup(alert.file_hash).get("verdict") == "suspicious":
        signals.append(f"threat intel: hash {alert.file_hash} suspicious")
    return signals


def apply_guardrails(verdict: Verdict, alert: Alert) -> Verdict:
    """Дүгнэлтийг шалгаж, шаардлагатай бол засна. Шинэ Verdict буцаана."""
    v = verdict.model_copy(deep=True)
    notes: list[str] = []

    # 1. alert_id-г LLM өөрчлөх ёсгүй.
    v.alert_id = alert.alert_id

    # 2. Үйлдлийн target нь alert-д байгаа объект байх ёстой (injection-оос хамгаална),
    #    давхардсаныг хасна.
    targets = allowed_targets(alert)
    kept: list[ProposedAction] = []
    seen: set[tuple[str, str]] = set()
    for action in v.proposed_actions:
        key = (action.type, action.target)
        if key in seen:
            continue
        seen.add(key)
        if action.target in targets.get(action.type, set()):
            kept.append(action)
        else:
            notes.append(f"[guardrail] {action.type}({action.target}) хасагдав: target alert-д байхгүй.")
    v.proposed_actions = kept

    # 3. Итгэл бага бол хүн шийднэ.
    if v.verdict != "needs_human" and v.confidence < config.CONFIDENCE_THRESHOLD:
        notes.append(
            f"[guardrail] confidence {v.confidence:.2f} < {config.CONFIDENCE_THRESHOLD:.2f} тул хүн рүү шилжүүлэв "
            f"(агентын анхны дүгнэлт: {v.verdict})."
        )
        v.verdict = "needs_human"

    # 4. False positive бол хариу арга хэмжээ санал болгохгүй.
    if v.verdict == "false_positive" and v.proposed_actions:
        notes.append("[guardrail] false_positive дүгнэлттэй тул санал болгосон үйлдлүүдийг хасав.")
        v.proposed_actions = []

    # 5. Хүчтэй хорлонтой нотолгоо байхад false positive гэж хаахгүй — хүн шийднэ.
    if v.verdict == "false_positive":
        evidence = strong_malicious_evidence(alert)
        if evidence:
            notes.append(
                "[guardrail] false_positive гэсэн ч хүчтэй хорлонтой нотолгоо байгаа тул хүн рүү шилжүүлэв: "
                + "; ".join(evidence)
            )
            v.verdict = "needs_human"

    # 6. Сэжигтэй (suspicious) IP оролцсон alert-ийг false positive гэж хаахгүй — хүн шийднэ.
    if v.verdict == "false_positive":
        signals = suspicious_signals(alert)
        if signals:
            notes.append(
                "[guardrail] false_positive гэсэн ч тайлбарлагдаагүй сэжигтэй шинж байгаа тул хүн рүү шилжүүлэв: "
                + "; ".join(signals)
            )
            v.verdict = "needs_human"

    # 7. Critical alert-ийг өндөр итгэлгүйгээр false positive гэж хаахгүй.
    if alert.severity == "critical" and v.verdict == "false_positive" and v.confidence < 0.85:
        notes.append("[guardrail] critical alert-ийг 0.85-аас бага итгэлтэйгээр хаах боломжгүй — хүн шийднэ.")
        v.verdict = "needs_human"

    v.reasoning = list(v.reasoning) + notes
    return v


def fallback_verdict(alert: Alert, reason: str, tool_calls: int = 0) -> Verdict:
    """LLM ажиллахгүй / хариу буруу үед аюулгүй дүгнэлт: хүн шийднэ."""
    return Verdict(
        alert_id=alert.alert_id,
        verdict="needs_human",
        confidence=0.0,
        mitre_technique=alert.mitre_technique,
        summary=f"{alert.rule_name} — автомат шинжилгээ амжилтгүй, аналист шалгах шаардлагатай.",
        reasoning=[f"[fallback] {reason}"],
        proposed_actions=[],
        tool_calls=tool_calls,
    )
