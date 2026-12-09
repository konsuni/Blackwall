"use client";
import { useState } from "react";
import type { Alert, Detail } from "../lib/types";
import { SEV_LABEL, SEV_RANK, VER_LABEL, ago, fmtTime, vOf } from "../lib/format";
import { Sev, Verdict } from "./ui";

type Row = { a: Alert; d?: Detail };

export default function Wall({ rows, matches, selId, newIds, scanning, onOpen }: {
  rows: Row[];
  matches: (r: Row) => boolean;
  selId: string | null;
  newIds: Set<string>;
  scanning: boolean;
  onOpen: (id: string) => void;
}) {
  const [tip, setTip] = useState<{ r: Row; x: number } | null>(null);
  const show = (r: Row, el: HTMLElement) => {
    const wall = el.parentElement!.parentElement!.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    setTip({ r, x: Math.min(Math.max(b.left - wall.left + b.width / 2, 130), wall.width - 130) });
  };

  if (!rows.length) {
    return (
      <div className="wall-box">
        <div className="wall skeleton" aria-busy="true" aria-label="Alert ачаалж байна">
          {Array.from({ length: 24 }, (_, i) => <span key={i} className="brick ghost" style={{ "--h": 1 + ((i * 7) % 4), "--i": i } as React.CSSProperties} />)}
        </div>
      </div>
    );
  }

  return (
    <div className="wall-box" onMouseLeave={() => setTip(null)}>
      <div className={`wall ${scanning ? "scanning" : ""}`}>
      {rows.map((r, i) => {
        const v = vOf(r.d);
        const t = fmtTime(r.a.timestamp);
        return (
          <button key={r.a.alert_id}
            className={`brick v-${v} ${matches(r) ? "" : "faded"} ${selId === r.a.alert_id ? "current" : ""} ${newIds.has(r.a.alert_id) ? "fresh" : ""}`}
            style={{ "--h": SEV_RANK[r.a.severity] ?? 1, "--i": i } as React.CSSProperties}
            aria-label={`${t.t} ${r.a.rule_name}, ${SEV_LABEL[r.a.severity] ?? r.a.severity}, ${VER_LABEL[v]}`}
            onMouseEnter={(e) => show(r, e.currentTarget)} onFocus={(e) => show(r, e.currentTarget)} onBlur={() => setTip(null)}
            onClick={() => onOpen(r.a.alert_id)} />
        );
      })}
      </div>
      {tip && (
        <div className={`tip v-${vOf(tip.r.d)}`} style={{ left: tip.x }} key={tip.r.a.alert_id} role="tooltip">
          <div className="tip-top"><span>{fmtTime(tip.r.a.timestamp).t}</span><span className="dim">{ago(tip.r.a.timestamp)}</span></div>
          <div className="tip-rule">{tip.r.a.rule_name}</div>
          <div className="tip-who">{tip.r.a.user ? `${tip.r.a.user}@` : ""}{tip.r.a.host?.name}</div>
          <div className="tip-meta"><Sev s={tip.r.a.severity} /><Verdict v={vOf(tip.r.d)} /></div>
        </div>
      )}
    </div>
  );
}
