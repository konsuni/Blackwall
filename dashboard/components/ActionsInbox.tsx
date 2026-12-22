"use client";
import type { ActionT } from "../lib/types";
import { ACT_LABEL, ACT_TYPE, ago, currentActions, dvOf, fmtTime } from "../lib/format";
import type { Row } from "./AlertWall";
import { HoldButton, Sev, Verdict } from "./ui";

export default function ActionsInbox({ rows, busy, now, onOpen, onDecide }: {
  rows: Row[];
  busy: string;
  now: number;
  onOpen: (id: string) => void;
  onDecide: (a: ActionT, kind: "approve" | "reject") => void;
}) {
  const waiting = rows
    .map((r) => ({ r, acts: currentActions(r.d).filter((a) => a.status === "pending") }))
    .filter((x) => x.acts.length)
    .sort((x, y) => (x.r.a.timestamp < y.r.a.timestamp ? 1 : -1));
  const decided = rows
    .flatMap((r) => currentActions(r.d).filter((a) => a.status !== "pending").map((a) => ({ r, a })))
    .sort((x, y) => ((x.a.decided_at ?? "") < (y.a.decided_at ?? "") ? 1 : -1));

  return (
    <div className="inbox">
      <section>
        <h2 className="h2">Таны зөвшөөрөл хүлээж буй арга хэмжээ</h2>
        <p className="dim inbox-sub">Агент зөвхөн санал болгоно. Та зөвшөөрөх хүртэл юу ч хэрэгжихгүй.</p>
        {waiting.length === 0 ? (
          <div className="empty">
            <p>Зөвшөөрөл хүлээж буй арга хэмжээ алга.</p>
            <p className="dim">Агент шинэ халдлага илрүүлж, арга хэмжээ санал болговол энд гарна.</p>
          </div>
        ) : (
          <ul className="inbox-list">
            {waiting.map(({ r, acts }) => (
              <li key={r.a.alert_id} className="inbox-item">
                <button className="inbox-alert" onClick={() => onOpen(r.a.alert_id)}>
                  <span className="inbox-rule">{r.a.rule_name}</span>
                  <span className="inbox-meta">
                    <span className="code dim">{r.a.user ? `${r.a.user}@` : ""}{r.a.host?.name}</span>
                    <Sev s={r.a.severity} />
                    <Verdict v={dvOf(r.d)} />
                    <span className="dim">{fmtTime(r.a.timestamp).t}, {ago(r.a.timestamp, now)}</span>
                  </span>
                </button>
                <div className="inbox-acts">
                  {acts.map((a) => (
                    <div key={a.id} className="action s-pending">
                      <div className="what">
                        <span className="what-t">{ACT_TYPE[a.type] ?? a.type}</span>
                        <span className="code">{a.target}</span>
                        {a.dry_run && <span className="dry">Туршилтын горим</span>}
                      </div>
                      <div className="decide">
                        <HoldButton disabled={busy === `act${a.id}`} onConfirm={() => onDecide(a, "approve")}>Дарж байгаад зөвшөөрөх</HoldButton>
                        <HoldButton tone="ghost" disabled={busy === `act${a.id}`} onConfirm={() => onDecide(a, "reject")}>Татгалзах</HoldButton>
                      </div>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {decided.length > 0 && (
        <section className="history">
          <h2 className="h3">Шийдсэн</h2>
          <table className="tbl compact">
            <thead><tr><th>Арга хэмжээ</th><th>Alert</th><th>Шийдвэр</th><th className="hide-sm">Үр дүн</th></tr></thead>
            <tbody>
              {decided.map(({ r, a }) => (
                <tr key={a.id} onClick={() => onOpen(r.a.alert_id)} tabIndex={0}
                  onKeyDown={(e) => { if (e.key === "Enter") onOpen(r.a.alert_id); }}>
                  <td><span className="what-t">{ACT_TYPE[a.type] ?? a.type}</span> <span className="code dim">{a.target}</span></td>
                  <td>{r.a.rule_name}</td>
                  <td><b>{ACT_LABEL[a.status] ?? a.status}</b>{a.decided_by ? `, ${a.decided_by}` : ""}</td>
                  <td className="hide-sm code dim res-cell">{a.result ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
