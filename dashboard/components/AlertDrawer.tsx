"use client";
import { useEffect, useRef, useState } from "react";
import type { ActionT, Alert, Detail } from "../lib/types";
import {
  SEV_LABEL, aiFailure, ago, currentActions, dvOf, failureFix, failureWhy, fmtNum, fmtTime, isSample, num, reasons, str, vOf,
} from "../lib/format";
import { actPlain, actResult, plainTitle, plainWhere } from "../lib/plain";
import { Icon, Pill, reducedMotion } from "./ui";

const SAYS: Record<string, string> = {
  true_positive: "AI үүнийг халдлага гэж үзэж байна.",
  false_positive: "AI үүнийг хуурамч дохио гэж үзээд өөрөө хаасан.",
  needs_human: "AI итгэлтэй биш байна. Та өөрөө шалгаад шийднэ үү.",
};

export default function AlertDrawer({ alert, detail, live, busy, feedbackSent, onClose, onTriage, onAsk, onRejectAll, onFeedback }: {
  alert: Alert;
  detail?: Detail;
  live: boolean;
  busy: string;
  feedbackSent?: string;
  onClose: () => void;
  onTriage: () => void;
  onAsk: (a: ActionT) => void;
  onRejectAll: () => void;
  onFeedback: (correct: boolean, note: string) => void;
}) {
  const [note, setNote] = useState("");
  const [closing, setClosing] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const v = vOf(detail);
  const dv = dvOf(detail);
  const fail = aiFailure(detail);
  const sample = isSample(detail);
  const conf = num(detail, "confidence");
  const steps = reasons(detail);
  const acts = currentActions(detail);
  const pending = acts.filter((a) => a.status === "pending");
  const model = str(detail, "model");
  const tokIn = num(detail, "input_tokens"), tokOut = num(detail, "output_tokens");
  const dur = num(detail, "duration_ms");
  const t = fmtTime(alert.timestamp);
  const triaging = busy === "triage";

  const close = () => { if (reducedMotion()) onClose(); else setClosing(true); };

  useEffect(() => { setNote(""); panel.current?.scrollTo({ top: 0 }); }, [alert.alert_id]);
  useEffect(() => { panel.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".modal")) close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className={`drawer-root ${closing ? "closing" : ""}`} onAnimationEnd={(e) => { if (closing && (e.animationName === "drawer-out" || e.animationName === "sheet-out")) onClose(); }}>
      <div className="scrim" onClick={close} />
      <aside className="drawer" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={plainTitle(alert)}>
        <header className="drawer-bar">
          {detail ? <Pill v={dv} /> : <span className="sk w60" />}
          <span className="dim">{ago(alert.timestamp)}</span>
          <button className="icon-btn" onClick={close} aria-label="Хаах">{Icon.close}</button>
        </header>

        <div className="drawer-body" key={alert.alert_id}>
          <div className="d-head">
            <h2 className="d-title">{plainTitle(alert)}</h2>
            <p className="d-where">{plainWhere(alert)}{(alert.count ?? 1) > 1 ? `. ${alert.count} удаа давтагдсан.` : ""}</p>
          </div>

          {!detail ? (
            <section className="d-ai" aria-busy="true"><span className="sk w60" /><span className="sk w90" /><span className="sk w75" /></section>
          ) : triaging ? (
            <section className="d-ai thinking"><p className="d-says">AI шалгаж байна. 1–5 минут болно.</p><div className="bar-run" aria-hidden /></section>
          ) : fail ? (
            <section className="d-ai failed">
              <p className="d-says">AI энэ үйл явдлыг шалгаж чадсангүй.</p>
              <p>Шалтгаан: {failureWhy(fail)}. Та өөрөө шалгах эсвэл AI-аар дахин шалгуулах хэрэгтэй.</p>
              <p className="dim small">Засах арга: {failureFix(fail)}</p>
              {live && <button className="btn solid" onClick={onTriage}>Дахин шалгуулах</button>}
              <details className="raw"><summary>AI-ийн алдааны мэдээлэл</summary><code>{fail.raw}</code></details>
            </section>
          ) : !detail.verdict ? (
            <section className="d-ai">
              <p className="d-says">AI хараахан шалгаагүй байна.</p>
              {live && <button className="btn solid" onClick={onTriage}>AI-аар шалгуулах</button>}
            </section>
          ) : (
            <section className={`d-ai v-${v}`}>
              <p className="d-says">
                {SAYS[v]}
                {conf !== null && conf > 0 && <span className="d-conf">{Math.round(conf * 100)}% итгэлтэй</span>}
              </p>
              {str(detail, "summary") && <p className="d-summary">{str(detail, "summary")}</p>}
              {sample && <p className="dim small">Энэ бол жишээ дүгнэлт, AI-ийн бодит хариу биш.</p>}
            </section>
          )}

          {acts.length > 0 && (
            <section className="d-block">
              <h3 className="d-h3">Юу хийх вэ?</h3>
              <ul className="d-acts">
                {acts.map((a) => (
                  <li key={a.id} className={`d-act s-${a.status}`}>
                    <span className="d-act-t">
                      <b>{a.target}</b>
                      {a.dry_run && <small>Туршилтын горим: бодитоор хийгдэхгүй.</small>}
                    </span>
                    {a.status === "pending" ? (
                      <button className="btn solid sm" disabled={busy === `act${a.id}`} onClick={() => onAsk(a)}>{actPlain(a.type).verb}</button>
                    ) : (
                      <span className={`d-act-s s-${a.status}`}>
                        {actResult(a)}{a.decided_by ? `, ${a.decided_by}` : ""}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {pending.length > 0 && (
                <button className="btn ghost sm" disabled={busy === `rej${alert.alert_id}`} onClick={onRejectAll}>Хэрэггүй, юу ч хийхгүй</button>
              )}
            </section>
          )}

          {steps.length > 0 && !fail && !triaging && (
            <details className="d-block d-why">
              <summary className="d-h3">AI яагаад ингэж үзсэн бэ?</summary>
              <ol className="why">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
            </details>
          )}

          {!fail && detail?.verdict && !triaging && (
            <section className="d-block">
              <h3 className="d-h3">AI зөв байсан уу?</h3>
              {feedbackSent ? <p className="sent">{Icon.check} {feedbackSent}</p> : (
                <div className="fb">
                  <button className="btn soft sm" disabled={busy === "fb"} onClick={() => onFeedback(true, note)}>Тийм, зөв</button>
                  <button className="btn soft sm" disabled={busy === "fb"} onClick={() => onFeedback(false, note)}>Үгүй, буруу</button>
                  <input className="input" placeholder="Тайлбар (заавал биш)" value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
              )}
            </section>
          )}

          <details className="d-block d-tech">
            <summary className="d-h3">Техникийн мэдээлэл</summary>
            <dl className="kv">
              <dt>Цаг</dt><dd>{t.day} {t.t}</dd>
              <dt>Дүрэм</dt><dd>{alert.rule_name} ({alert.rule_id})</dd>
              <dt>Ноцтой байдал</dt><dd>{SEV_LABEL[alert.severity] ?? alert.severity}</dd>
              {alert.mitre_technique && (
                <><dt>ATT&amp;CK</dt><dd><a href={`https://attack.mitre.org/techniques/${alert.mitre_technique.replace(".", "/")}/`} target="_blank" rel="noreferrer">{alert.mitre_technique}</a></dd></>
              )}
              <dt>Компьютер</dt><dd>{alert.host.name}{alert.host.ip ? `, ${alert.host.ip}` : ""}</dd>
              {(alert.process?.parent || alert.process?.name) && <><dt>Програм</dt><dd>{alert.process?.parent ? `${alert.process.parent} → ` : ""}{alert.process?.name}</dd></>}
              {(alert.network?.src_ip || alert.network?.dst_ip) && <><dt>Сүлжээ</dt><dd>{alert.network?.src_ip ?? "?"} → {alert.network?.dst_ip ?? "?"}</dd></>}
              {alert.file_hash && <><dt>Hash</dt><dd className="wrap">{alert.file_hash}</dd></>}
              {model && <><dt>AI загвар</dt><dd>{model}</dd></>}
              {tokIn !== null && tokOut !== null && tokIn + tokOut > 0 && <><dt>Токен</dt><dd>{fmtNum(tokIn + tokOut)}</dd></>}
              {dur !== null && dur > 0 && <><dt>Шалгасан хугацаа</dt><dd>{(dur / 1000).toFixed(1)} сек</dd></>}
            </dl>
            {alert.process?.cmdline && <pre className="term small">{alert.process.cmdline}</pre>}
            {live && detail?.verdict && !fail && !triaging && <button className="btn ghost sm" onClick={onTriage}>AI-аар дахин шалгуулах</button>}
          </details>
        </div>
      </aside>
    </div>
  );
}
