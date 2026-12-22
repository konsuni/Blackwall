"use client";
import { useEffect, useRef, useState } from "react";
import type { ActionT, Alert, Detail } from "../lib/types";
import {
  ACT_LABEL, ACT_TYPE, VER_LABEL, aiFailure, ago, currentActions, dvOf, failureFix, failureWhy, fmtNum, fmtTime,
  isSample, num, reasons, str, vOf,
} from "../lib/format";
import { HoldButton, Kbd, Ring, Sev, reducedMotion } from "./ui";

export default function AlertDrawer({ alert, detail, live, busy, feedbackSent, onClose, onPrev, onNext, onTriage, onDecide, onFeedback }: {
  alert: Alert;
  detail?: Detail;
  live: boolean;
  busy: string;
  feedbackSent?: string;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onTriage: () => void;
  onDecide: (a: ActionT, kind: "approve" | "reject") => void;
  onFeedback: (correct: boolean, note: string) => void;
}) {
  const [note, setNote] = useState("");
  const [closing, setClosing] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const v = vOf(detail);
  const fail = aiFailure(detail);
  const sample = isSample(detail);
  const conf = num(detail, "confidence");
  const steps = reasons(detail);
  const actions = currentActions(detail);
  const model = str(detail, "model");
  const tokIn = num(detail, "input_tokens"), tokOut = num(detail, "output_tokens");
  const tools = num(detail, "tool_calls"), dur = num(detail, "duration_ms");
  const t = fmtTime(alert.timestamp);
  const triaging = busy === "triage";
  const loading = !detail;

  const close = () => { if (reducedMotion()) onClose(); else setClosing(true); };

  useEffect(() => { setNote(""); panel.current?.scrollTo({ top: 0 }); }, [alert.alert_id]);
  useEffect(() => { panel.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === "Escape") close();
      if (e.key === "j" && onNext) onNext();
      if (e.key === "k" && onPrev) onPrev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className={`drawer-root ${closing ? "closing" : ""}`} onAnimationEnd={(e) => { if (closing && e.animationName === "drawer-out") onClose(); }}>
      <div className="scrim" onClick={close} />
      <aside className={`drawer v-${dvOf(detail)}`} ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={alert.rule_name}>
        <header className="drawer-bar">
          <div className="drawer-nav">
            <button className="icon-btn" onClick={onPrev} disabled={!onPrev} aria-label="Өмнөх alert">
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <button className="icon-btn" onClick={onNext} disabled={!onNext} aria-label="Дараагийн alert">
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <span className="dim hint"><Kbd>K</Kbd><Kbd>J</Kbd> шилжих</span>
          </div>
          <button className="icon-btn wide" onClick={close} aria-label="Хаах">Хаах <Kbd>Esc</Kbd></button>
        </header>

        <div className="drawer-body" key={alert.alert_id}>
          <div className="d-head">
            <Sev s={alert.severity} />
            <h2 className="d-title">{alert.rule_name}</h2>
            <p className="dim">{t.day} {t.t}, {ago(alert.timestamp)}{(alert.count ?? 1) > 1 ? `, ${alert.count} удаа давтагдсан` : ""}</p>
          </div>

          {loading ? (
            <section className="judge skeleton-judge" aria-busy="true"><span className="sk w60" /><span className="sk w90" /><span className="sk w75" /></section>
          ) : fail ? (
            <section className="judge failed">
              <div className="judge-main">
                <p className="judge-k">AI агентын дүгнэлт</p>
                <p className="judge-v">AI ажиллаж чадсангүй</p>
                <p className="summary">
                  {failureWhy(fail)}.{" "}
                  {fail.kind === "stub" ? `Агентын гаргасан «${VER_LABEL[v]}» төлөв AI-ийн дүгнэлт биш.` : "Энэ alert-ыг агент шинжлээгүй тул «Хүн шалгах» төлөвт оруулсан."}
                </p>
                <p className="dim fix">{failureFix(fail)}</p>
                <details className="raw-err"><summary>{fail.kind === "stub" ? "Агентын гаралт" : "Агентын алдааны мэдээлэл"}</summary><code>{fail.raw}</code></details>
              </div>
            </section>
          ) : (
            <section className={`judge v-${v} ${triaging ? "thinking" : ""}`}>
              <div className="judge-main">
                <p className="judge-k">{sample ? "AI агентын дүгнэлт, жишээ" : "AI агентын дүгнэлт"}</p>
                <p className="judge-v">{triaging ? "Шинжилж байна" : VER_LABEL[v]}</p>
                {str(detail, "summary") && <p className="summary">{str(detail, "summary")}</p>}
                {detail?.verdict && !triaging && (
                  sample ? <p className="dim judge-meta">Жишээ өгөгдөл: энэ дүгнэлт UI-г харуулах зорилготой, агентын бодит гаралт биш.</p> : (
                    <dl className="judge-meta">
                      {model && <div><dt>Загвар</dt><dd>{model}</dd></div>}
                      {tools !== null && <div><dt>Хэрэгсэл</dt><dd>{tools}</dd></div>}
                      {tokIn !== null && tokOut !== null && tokIn + tokOut > 0 && <div><dt>Токен</dt><dd>{fmtNum(tokIn + tokOut)}</dd></div>}
                      {dur !== null && <div><dt>Хугацаа</dt><dd>{(dur / 1000).toFixed(1)} сек</dd></div>}
                    </dl>
                  )
                )}
              </div>
              {conf !== null && conf > 0 && !triaging && <Ring key={alert.alert_id} value={conf} />}
              {triaging && <div className="scanline" aria-hidden />}
            </section>
          )}

          {steps.length > 0 && !fail && (
            <section className="block">
              <h3 className="h3">Агент юу шалгасан бэ</h3>
              <ol className="steps">{steps.map((s, i) => <li key={i} style={{ "--i": i } as React.CSSProperties}>{s}</li>)}</ol>
            </section>
          )}
          {detail && !detail.verdict && !triaging && <p className="dim block">Агент энэ alert-ыг хараахан шинжлээгүй.</p>}
          {live && detail && (
            <button className="btn ghost" onClick={onTriage} disabled={triaging}>
              {triaging ? "Агент ажиллаж байна, 1–5 минут болно" : detail.verdict ? "Дахин шинжлүүлэх" : "AI-аар шинжлүүлэх"}
            </button>
          )}

          <section className="block">
            <h3 className="h3">Хариу арга хэмжээ</h3>
            {actions.length === 0 ? <p className="dim">Агент арга хэмжээ санал болгоогүй.</p> : actions.map((a) => (
              <div key={a.id} className={`action s-${a.status}`}>
                <div className="what">
                  <span className="what-t">{ACT_TYPE[a.type] ?? a.type}</span>
                  <span className="code">{a.target}</span>
                  {a.dry_run && <span className="dry">Туршилтын горим: бодитоор хэрэгжихгүй</span>}
                </div>
                {a.status === "pending" ? (
                  <div className="decide">
                    <HoldButton disabled={busy === `act${a.id}`} onConfirm={() => onDecide(a, "approve")}>Дарж байгаад зөвшөөрөх</HoldButton>
                    <HoldButton tone="ghost" disabled={busy === `act${a.id}`} onConfirm={() => onDecide(a, "reject")}>Татгалзах</HoldButton>
                  </div>
                ) : (
                  <p className={`done s-${a.status}`}>
                    <span><b>{ACT_LABEL[a.status] ?? a.status}</b>{a.decided_by ? `, ${a.decided_by}` : ""}</span>
                    {a.result && <span className="dim res code">{a.result}</span>}
                  </p>
                )}
              </div>
            ))}
          </section>

          <section className="block">
            <h3 className="h3">Alert-ын мэдээлэл</h3>
            <dl className="kv">
              <dt>Хаана</dt><dd><span className="code">{alert.user ? `${alert.user}@` : ""}{alert.host.name}</span> <span className="dim code">{alert.host.ip ?? ""}</span></dd>
              {(alert.process?.parent || alert.process?.name) && (
                <><dt>Процесс</dt><dd className="code">{alert.process?.parent ?? "?"}<span className="arrow">›</span>{alert.process?.name ?? "?"}</dd></>
              )}
              <dt>ATT&amp;CK</dt><dd className="code">{alert.mitre_technique ? <a href={`https://attack.mitre.org/techniques/${alert.mitre_technique.replace(".", "/")}/`} target="_blank" rel="noreferrer">{alert.mitre_technique}</a> : "—"}</dd>
              <dt>Wazuh дүрэм</dt><dd className="code">{alert.rule_id}{alert.rule_level != null ? `, түвшин ${alert.rule_level}` : ""}</dd>
              {(alert.network?.src_ip || alert.network?.dst_ip) && (
                <><dt>Сүлжээ</dt><dd className="code">{alert.network?.src_ip ?? "?"}<span className="arrow">›</span>{alert.network?.dst_ip ?? "?"}</dd></>
              )}
              {alert.file_hash && <><dt>Hash</dt><dd className="code wrap">{alert.file_hash}</dd></>}
            </dl>
            {alert.process?.cmdline && <pre className="term">{alert.process.cmdline}</pre>}
          </section>

          {!fail && detail?.verdict && (
            <section className="block">
              <h3 className="h3">Агентын дүгнэлт зөв үү?</h3>
              {feedbackSent ? <p className="sent">{feedbackSent}</p> : (
                <div className="fb">
                  <input className="input" placeholder="Тайлбар нэмэх (заавал биш)" value={note} onChange={(e) => setNote(e.target.value)} />
                  <button className="btn ghost" disabled={busy === "fb"} onClick={() => onFeedback(true, note)}>Зөв</button>
                  <button className="btn ghost" disabled={busy === "fb"} onClick={() => onFeedback(false, note)}>Буруу</button>
                </div>
              )}
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
