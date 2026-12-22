"use client";
import { useMemo, useState } from "react";
import type { Row } from "../lib/types";
import { VER_LABEL, ago, currentActions, dvOf, type DV } from "../lib/format";
import { plainTitle, plainWhere } from "../lib/plain";
import { Icon, Pill } from "./ui";

export function EventList({ rows, now, loadingIds, onOpen }: {
  rows: Row[]; now: number; loadingIds: Set<string>; onOpen: (id: string) => void;
}) {
  return (
    <ul className="events">
      {rows.map(({ a, d }) => {
        const v = dvOf(d);
        const waiting = !d && loadingIds.has(a.alert_id);
        const pend = currentActions(d).filter((x) => x.status === "pending").length;
        return (
          <li key={a.alert_id}>
            <button className={`ev v-${v}`} onClick={() => onOpen(a.alert_id)}>
              <span className="ev-dot" aria-hidden />
              <span className="ev-main">
                <span className="ev-t">{plainTitle(a)}</span>
                <span className="ev-w">{plainWhere(a)}</span>
              </span>
              <span className="ev-v">
                {waiting ? <span className="sk w80" aria-label="Ачаалж байна" /> : <Pill v={v} />}
                {pend > 0 && <small className="ev-pend">{pend} шийдвэр хүлээж байна</small>}
              </span>
              <span className="ev-time">{ago(a.timestamp, now)}</span>
              <span className="ev-go" aria-hidden>{Icon.arrow}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const FILTERS: ("all" | DV)[] = ["all", "true_positive", "needs_human", "false_positive", "failed", "none"];

export default function History({ rows, now, loadingIds, onOpen }: {
  rows: Row[]; now: number; loadingIds: Set<string>; onOpen: (id: string) => void;
}) {
  const [f, setF] = useState<"all" | DV>("all");
  const [q, setQ] = useState("");
  const count = (k: "all" | DV) => (k === "all" ? rows.length : rows.filter((r) => dvOf(r.d) === k).length);
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => rows.filter((r) =>
    (f === "all" || dvOf(r.d) === f) &&
    (!needle || [plainTitle(r.a), r.a.rule_name, r.a.host?.name, r.a.host?.ip, r.a.user, r.a.process?.name, r.a.network?.src_ip, r.a.network?.dst_ip]
      .some((x) => x?.toLowerCase().includes(needle))),
  ), [rows, f, needle]);

  return (
    <section className="c-page">
      <h1 className="c-h">Түүх</h1>
      <p className="c-sub">Blackwall-ийн шалгасан бүх үйл явдал. Шинэ нь дээрээ.</p>
      <div className="hist-bar">
        <div className="chips" role="group" aria-label="Дүгнэлтээр шүүх">
          {FILTERS.filter((k) => k === "all" || k === "true_positive" || k === "false_positive" || k === "needs_human" || count(k) > 0).map((k) => (
            <button key={k} className={`chip ${f === k ? "on" : ""}`} aria-pressed={f === k} onClick={() => setF(k)}>
              {k === "all" ? "Бүгд" : VER_LABEL[k]} <span className="n">{count(k)}</span>
            </button>
          ))}
        </div>
        <label className="search">
          {Icon.search}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Компьютер, хэрэглэгч, хаяг хайх" aria-label="Хайх"
            onKeyDown={(e) => { if (e.key === "Escape") setQ(""); }} />
        </label>
      </div>
      {shown.length ? (
        <EventList rows={shown} now={now} loadingIds={loadingIds} onOpen={onOpen} />
      ) : (
        <div className="empty">
          <p>Энэ шүүлтүүрт тохирох үйл явдал алга.</p>
          <button className="btn ghost" onClick={() => { setF("all"); setQ(""); }}>Шүүлтүүрийг арилгах</button>
        </div>
      )}
    </section>
  );
}
