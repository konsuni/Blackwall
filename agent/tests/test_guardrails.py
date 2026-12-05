from guardrails import apply_guardrails, fallback_verdict
from schemas import ProposedAction, Verdict


def _verdict(alert, **kw):
    base = dict(
        alert_id=alert.alert_id, verdict="true_positive", confidence=0.9,
        summary="s", reasoning=["r"], proposed_actions=[],
    )
    base.update(kw)
    return Verdict(**base)


def test_drops_actions_on_targets_not_in_alert(sample_alert):
    v = _verdict(sample_alert, proposed_actions=[
        ProposedAction(type="isolate_host", target="win-victim-01"),
        ProposedAction(type="isolate_host", target="domain-controller-01"),  # injection-ий жишээ
        ProposedAction(type="kill_process", target="powershell.exe"),
        ProposedAction(type="kill_process", target="powershell.exe"),  # давхардал
    ])
    out = apply_guardrails(v, sample_alert)
    assert [(a.type, a.target) for a in out.proposed_actions] == [
        ("isolate_host", "win-victim-01"), ("kill_process", "powershell.exe"),
    ]
    assert any("domain-controller-01" in r for r in out.reasoning)


def test_low_confidence_goes_to_human(sample_alert):
    out = apply_guardrails(_verdict(sample_alert, confidence=0.3), sample_alert)
    assert out.verdict == "needs_human"


def test_false_positive_has_no_actions(sample_alert):
    v = _verdict(sample_alert, verdict="false_positive",
                 proposed_actions=[ProposedAction(type="kill_process", target="powershell.exe")])
    assert apply_guardrails(v, sample_alert).proposed_actions == []


def test_critical_not_closed_without_high_confidence(sample_alert):
    alert = sample_alert.model_copy(update={"severity": "critical"})
    out = apply_guardrails(_verdict(alert, verdict="false_positive", confidence=0.7), alert)
    assert out.verdict == "needs_human"


def test_alert_id_is_forced(sample_alert):
    out = apply_guardrails(_verdict(sample_alert, alert_id="spoofed"), sample_alert)
    assert out.alert_id == sample_alert.alert_id


def test_false_positive_with_strong_evidence_goes_to_human(sample_alert):
    alert = sample_alert.model_copy(update={"process": sample_alert.process.model_copy(
        update={"name": "vssadmin.exe", "cmdline": "vssadmin.exe delete shadows /all /quiet"})})
    out = apply_guardrails(_verdict(alert, verdict="false_positive", confidence=0.85), alert)
    assert out.verdict == "needs_human"
    assert any("ransomware" in r for r in out.reasoning)


def test_malicious_hash_blocks_false_positive(sample_alert):
    alert = sample_alert.model_copy(update={"file_hash": "44d88612fea8a8f36de82e1278abb02f"})
    out = apply_guardrails(_verdict(alert, verdict="false_positive", confidence=0.9), alert)
    assert out.verdict == "needs_human"


def test_suspicious_ip_blocks_false_positive(sample_alert):
    alert = sample_alert.model_copy(update={"network": sample_alert.network.model_copy(
        update={"src_ip": "192.0.2.10"})})  # mock intel: tor-exit, suspicious
    out = apply_guardrails(_verdict(alert, verdict="false_positive", confidence=0.8), alert)
    assert out.verdict == "needs_human"
    assert any("suspicious" in r for r in out.reasoning)


def test_benign_ip_keeps_false_positive(sample_alert):
    alert = sample_alert.model_copy(update={
        "network": sample_alert.network.model_copy(update={"dst_ip": "8.8.8.8"}),
        "process": sample_alert.process.model_copy(update={"cmdline": "svchost.exe -k netsvcs"}),
    })
    out = apply_guardrails(_verdict(alert, verdict="false_positive", confidence=0.85), alert)
    assert out.verdict == "false_positive"


def test_benign_false_positive_is_kept(sample_alert):
    alert = sample_alert.model_copy(update={"process": sample_alert.process.model_copy(
        update={"cmdline": "powershell.exe Get-Service"})})
    out = apply_guardrails(_verdict(alert, verdict="false_positive", confidence=0.85), alert)
    assert out.verdict == "false_positive"


def test_fallback(sample_alert):
    v = fallback_verdict(sample_alert, "test")
    assert v.verdict == "needs_human" and v.proposed_actions == []
