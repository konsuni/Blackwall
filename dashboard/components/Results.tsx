"use client";
import { useMemo } from "react";
import type { Label, Row } from "../lib/types";
import { VER_LABEL, aiFailure, dvOf, isSample, num, verdictOf, type DV } from "../lib/format";
import { CountUp } from "./ui";

const TRUTH: Label[] = ["true_positive", "false_positive", "needs_human"];
const DIST: DV[] = ["true_positive", "needs_human", "false_positive", "failed", "none"];

export default function Results({ rows, demo }: { rows: Row[]; demo: boolean }) {
  const m = useMemo(() => {
    const judged = rows.filter((r) => verdictOf(r.d) && !aiFailure(r.d));
    const ev = judged.filter((r) => r.a.label);
    const tp = ev.filter((r) => verdictOf(r.d) === "true_positive" && r.a.label === "true_positive").length;
    const actPos = ev.filter((r) => r.a.label === "true_positive").length;
    const correct = ev.filter((r) => verdictOf(r.d) === r.a.label).length;
    const measured = judged.filter((r) => !isSample(r.d));
    const durs = measured.map((r) => num(r.d, "duration_ms")).filter((x): x is number => x !== null && x > 0);
    const preds: DV[] = ["true_positive", "false_positive", "needs_human", "failed", "none"];
    return {
      judged: judged.length,
      evaluated: ev.length,
      recall: actPos ? tp / actPos : null,
      accuracy: ev.length ? correct / ev.length : null,
      autoClosed: judged.length ? judged.filter((r) => verdictOf(r.d) === "false_positive").length / judged.length : null,
      avgSec: durs.length ? durs.reduce((s, x) => s + x, 0) / durs.length / 1000 : null,
      dist: DIST.map((v) => ({ v, n: rows.filter((r) => dvOf(r.d) === v).length })),
      preds,
      matrix: TRUTH.map((t) => preds.map((p) => rows.filter((r) => r.a.label === t && dvOf(r.d) === p).length)),
    };
  }, [rows]);

  const tiles: [string, number | null, string, string][] = [
    ["Жинхэнэ халдлагыг барьсан", m.recall, "%", "Бодит халдлагуудаас хэдийг нь AI таньсан бэ"],
    ["Зөв хариулсан", m.accuracy, "%", "AI-ийн хариу бодит байдалтай таарсан нь"],
    ["AI өөрөө хаасан", m.autoClosed, "%", "Хүн оролцохгүйгээр хаагдсан хуурамч дохио"],
  ];
  const maxCell = Math.max(1, ...m.matrix.flat());
  const segs = m.dist.filter((x) => x.n);

  return (
    <section className="c-page">
      <h1 className="c-h">AI хэр сайн ажиллаж байна?</h1>
      <p className="c-sub">
        {demo ? "Жишээ өгөгдөл дээр тооцсон тул AI-ийн бодит чадварыг харуулахгүй." : `Шалгасан ${m.judged} үйл явдал дээр тооцсон.`}
      </p>

      <div className="dist" aria-hidden>
        {segs.map((x, i) => (
          <span key={x.v} className={`dist-seg v-${x.v}`} style={{ flexGrow: x.n, "--i": i } as React.CSSProperties} />
        ))}
      </div>
      <ul className="dist-key">
        {segs.map((x) => <li key={x.v} className={`v-${x.v}`}><i aria-hidden /><b>{x.n}</b> {VER_LABEL[x.v]}</li>)}
      </ul>

      <dl className="tiles three">
        {tiles.map(([k, v, suf, why]) => (
          <div key={k} className="tile">
            <dt>{k}</dt>
            <dd className="tile-v"><CountUp value={v === null ? null : v * 100} suffix={suf} /></dd>
            <dd className="tile-why">{v === null ? "Бодит хариу нь мэдэгдэж буй үйл явдал хараахан алга." : why}</dd>
          </div>
        ))}
      </dl>

      <section className="lab">
        <h2 className="c-h2">Лабын туршилт</h2>
        <p>
          13 туршилтын дохиог AI-аар тус бүр 3 удаа шалгуулахад 39-өөс 37-д нь зөв хариулж, жинхэнэ халдлагыг нэгийг ч алгасаагүй.
          Нэг дохиог дунджаар 16.5 секундэд шалгасан. Буруу гарсан 2 нь AI-ийн сервер ачаалалтай байсны улмаас хугацаандаа хариу өгөөгүй тохиолдол.
        </p>
        {m.avgSec !== null && <p className="dim">Энд харагдаж буй бодит шалгалтын дундаж хугацаа: {m.avgSec.toFixed(1)} секунд.</p>}
      </section>

      {m.evaluated > 0 && (
        <details className="more">
          <summary>Дэлгэрэнгүй: AI-ийн хариу бодит байдалтай хэр таарсан бэ</summary>
          <p className="dim">Мөр нь бодит хариу, багана нь AI-ийн хариу. Ташуу шугам дээрх нь зөв.</p>
          <div className="matrix-wrap">
            <table className="matrix">
              <thead><tr><th />{m.preds.map((p) => <th key={p} scope="col">{VER_LABEL[p]}</th>)}</tr></thead>
              <tbody>
                {TRUTH.map((t, i) => (
                  <tr key={t}>
                    <th scope="row">{VER_LABEL[t]}</th>
                    {m.matrix[i].map((n, j) => (
                      <td key={j} className={m.preds[j] === t ? "diag" : ""} style={{ "--a": n / maxCell } as React.CSSProperties}>{n || ""}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
