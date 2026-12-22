"use client";
import { useMemo } from "react";
import type { Label } from "../lib/types";
import { VER_LABEL, VER_SHORT, aiFailure, isSample, num, verdictOf, type V } from "../lib/format";
import type { Row } from "./AlertWall";
import { CountUp } from "./ui";

const TRUTH: Label[] = ["true_positive", "false_positive", "needs_human"];
const PRED: V[] = ["true_positive", "false_positive", "needs_human", "none"];

export default function Metrics({ rows, pending, demo }: { rows: Row[]; pending: number; demo: boolean }) {
  const m = useMemo(() => {
    const triaged = rows.filter((r) => verdictOf(r.d));
    const failed = triaged.filter((r) => aiFailure(r.d)).length;
    const ev = triaged.filter((r) => r.a.label);
    const tp = ev.filter((r) => verdictOf(r.d) === "true_positive" && r.a.label === "true_positive").length;
    const predPos = ev.filter((r) => verdictOf(r.d) === "true_positive").length;
    const actPos = ev.filter((r) => r.a.label === "true_positive").length;
    const correct = ev.filter((r) => verdictOf(r.d) === r.a.label).length;
    const missed = ev.filter((r) => r.a.label === "true_positive" && verdictOf(r.d) === "false_positive").length;
    const measured = triaged.filter((r) => !aiFailure(r.d) && !isSample(r.d));
    const durs = measured.map((r) => num(r.d, "duration_ms")).filter((x): x is number => x !== null);
    const toks = measured.map((r) => (num(r.d, "input_tokens") ?? 0) + (num(r.d, "output_tokens") ?? 0)).filter((x) => x > 0);
    const dist = PRED.map((p) => ({ p, n: rows.filter((r) => (verdictOf(r.d) ?? "none") === p).length }));
    const matrix = TRUTH.map((t) => PRED.map((p) => rows.filter((r) => r.a.label === t && (verdictOf(r.d) ?? "none") === p).length));
    return {
      total: rows.length, triaged: triaged.length, failed, evaluated: ev.length, tp, predPos, actPos, correct, missed, dist, matrix,
      accuracy: ev.length ? correct / ev.length : null,
      precision: predPos ? tp / predPos : null,
      recall: actPos ? tp / actPos : null,
      autoClosed: triaged.length ? triaged.filter((r) => verdictOf(r.d) === "false_positive").length / triaged.length : null,
      avgSec: durs.length ? durs.reduce((s, x) => s + x, 0) / durs.length / 1000 : null,
      avgTokens: toks.length ? toks.reduce((s, x) => s + x, 0) / toks.length : null,
      llmRuns: toks.length,
    };
  }, [rows]);
  const maxCell = Math.max(1, ...m.matrix.flat());

  const stats: [string, number | null, string, string][] = [
    ["Recall", m.recall, "Жинхэнэ халдлагын хэдэн хувийг агент барьсан бэ",
      m.actPos ? `${m.actPos} халдлагаас ${m.tp}-г барьсан${m.missed ? `, ${m.missed}-г хуурамч гэж алгассан` : ""}.` : "Шошготой халдлага алга."],
    ["Precision", m.precision, "Халдлага гэсэн дүгнэлтийн хэд нь зөв бэ",
      m.predPos ? `${m.predPos} дүгнэлтээс ${m.tp} нь зөв.` : "Агент халдлага гэж дүгнээгүй."],
    ["Зөв дүгнэлт", m.accuracy, "Шошготой alert дээрх нийт нарийвчлал", `${m.evaluated} alert-аас ${m.correct} зөв.`],
    ["Автоматаар хаагдсан", m.autoClosed, "Шинжээчид хүрэлгүй хаагдсан хуурамч дохио", `Шинжилсэн ${m.triaged} alert дээр.`],
  ];

  return (
    <div className="metrics">
      {demo && <p className="notice">Жишээ өгөгдөл дээр тооцоолсон тул эдгээр тоо агентын бодит чадварыг илэрхийлэхгүй.</p>}
      {m.failed > 0 && (
        <p className="notice warn">
          {m.failed} дүгнэлтийг AI гаргаагүй: агент алдаа өгсөн эсвэл LLM-гүй stub горимд ажилласан. Тэдгээр нь доорх тоонд агентын дүгнэлт болж орсон.
        </p>
      )}

      <section className="m-block">
        <div className="m-head">
          <h2 className="h2">Агентын дүгнэлтийн тархалт</h2>
          <span className="dim">{m.total} alert, {pending} арга хэмжээ шийдвэр хүлээж байна</span>
        </div>
        <div className="dist" role="img" aria-label={m.dist.map((x) => `${VER_LABEL[x.p]} ${x.n}`).join(", ")}>
          {m.dist.filter((x) => x.n).map((x, i) => (
            <span key={x.p} className={`dist-seg v-${x.p}`} style={{ flexGrow: x.n, "--i": i } as React.CSSProperties}>
              <b><CountUp value={x.n} /></b> {VER_SHORT[x.p]}
            </span>
          ))}
        </div>
      </section>

      <div className="m-grid">
        <section className="m-block">
          <h2 className="h2">Гол үзүүлэлт</h2>
          <dl className="stats">
            {stats.map(([k, v, what, why]) => (
              <div key={k} className="stat">
                <dt><span>{k}</span><small className="dim">{what}</small></dt>
                <dd className="stat-v"><CountUp value={v === null ? null : v * 100} suffix="%" /></dd>
                <dd className="stat-bar"><i style={{ width: `${Math.round((v ?? 0) * 100)}%` }} /></dd>
                <dd className="stat-why dim">{why}</dd>
              </div>
            ))}
            <div className="stat">
              <dt><span>Дундаж хугацаа</span><small className="dim">Нэг alert шинжлэхэд</small></dt>
              <dd className="stat-v">{m.avgSec === null ? "—" : <CountUp value={m.avgSec} decimals={1} suffix=" сек" />}</dd>
              <dd className="stat-why dim">{m.avgSec === null ? "Амжилттай LLM дүгнэлт алга." : "Зорилт: 60 секундээс бага."}</dd>
            </div>
            <div className="stat">
              <dt><span>Дундаж токен</span><small className="dim">Нэг alert-д зарцуулсан (оролт ба гаралт)</small></dt>
              <dd className="stat-v">{m.avgTokens === null ? "—" : <CountUp value={m.avgTokens} />}</dd>
              <dd className="stat-why dim">{m.llmRuns ? `LLM-ээр амжилттай шинжилсэн ${m.llmRuns} alert дээр.` : "LLM-ээр амжилттай шинжилсэн alert алга."}</dd>
            </div>
          </dl>
        </section>

        <section className="m-block">
          <h2 className="h2">Дүгнэлт бодит байдалтай хэр таарсан бэ</h2>
          <p className="dim m-sub">Мөр нь бодит шошго, багана нь агентын дүгнэлт. Диагональ дээрх нь зөв.</p>
          {m.evaluated === 0 ? <p className="dim">Шошготой alert алга. Үнэлгээний өгөгдөл ачаалснаар энд гарна.</p> : (
            <table className="matrix">
              <thead><tr><th />{PRED.map((p) => <th key={p} scope="col">{VER_SHORT[p]}</th>)}</tr></thead>
              <tbody>
                {TRUTH.map((t, i) => (
                  <tr key={t}>
                    <th scope="row">{VER_SHORT[t]}</th>
                    {m.matrix[i].map((n, j) => {
                      const diag = PRED[j] === t;
                      const missed = t === "true_positive" && PRED[j] === "false_positive";
                      return (
                        <td key={j} className={`${diag ? "diag" : ""} ${missed && n ? "missed" : ""}`}
                          style={{ "--a": n / maxCell } as React.CSSProperties}>
                          {n || ""}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
