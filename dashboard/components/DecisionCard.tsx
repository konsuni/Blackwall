"use client";
import type { ActionT, Row } from "../lib/types";
import { ago, currentActions, dvOf, str } from "../lib/format";
import { actPlain, actResult, plainTitle, plainWhere } from "../lib/plain";
import { Icon, Pill } from "./ui";

export default function DecisionCard({ r, now, busy, index, onAsk, onRejectAll, onOpen }: {
  r: Row;
  now: number;
  busy: string;
  index: number;
  onAsk: (a: ActionT) => void;
  onRejectAll: () => void;
  onOpen: () => void;
}) {
  const v = dvOf(r.d);
  const acts = currentActions(r.d);
  const pending = acts.filter((a) => a.status === "pending");
  const done = acts.filter((a) => a.status !== "pending");
  const next = pending[0];
  const summary = str(r.d, "summary");

  return (
    <article className={`dcard v-${v}`} style={{ "--i": index } as React.CSSProperties}>
      <div className="dcard-top">
        <Pill v={v} />
        <span className="dim">{ago(r.a.timestamp, now)}</span>
      </div>
      <h3 className="dcard-h">{plainTitle(r.a)}</h3>
      <p className="dcard-where">{plainWhere(r.a)}</p>
      {summary && <p className="dcard-ai"><span className="ai-tag">AI</span>{summary}</p>}
      {done.length > 0 && (
        <ul className="dcard-done">
          {done.map((a) => (
            <li key={a.id} className={`s-${a.status}`}>
              {a.status === "rejected" || a.status === "failed" ? Icon.close : Icon.check}
              {actResult(a)}
            </li>
          ))}
        </ul>
      )}
      <div className="dcard-acts">
        {next && (
          <button className="btn solid" disabled={busy === `act${next.id}`} onClick={() => onAsk(next)}>
            {actPlain(next.type).verb}
          </button>
        )}
        {next && (
          <button className="btn ghost" disabled={busy === `rej${r.a.alert_id}`} onClick={onRejectAll}>Хэрэггүй</button>
        )}
        {v === "needs_human" && pending.length === 0 && <button className="btn solid" onClick={onOpen}>Шалгах</button>}
        <button className="link dcard-more" onClick={onOpen}>Дэлгэрэнгүй {Icon.arrow}</button>
      </div>
    </article>
  );
}
