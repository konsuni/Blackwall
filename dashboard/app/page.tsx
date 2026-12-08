"use client";
import { useMemo, useState } from "react";
import data from "../data/alerts.json";

// Өгөгдөл одоогоор MOCK. Supabase холбогдсоны дараа data/alerts.json-ийг
// Supabase-ийн alerts + verdicts хүснэгтийн уншилтаар солино.
type Row = (typeof data)[number];
const rows: Row[] = data;
const SEV_COLOR: Record<string, string> = { critical: "#ef4444", high: "#f97316", medium: "#eab308", low: "#22c55e" };
const VER_COLOR: Record<string, string> = { true_positive: "#ef4444", false_positive: "#22c55e", needs_human: "#eab308" };
const VER_LABEL: Record<string, string> = { true_positive: "Жинхэнэ халдлага", false_positive: "Хуурамч дохио", needs_human: "Хүн шалгана" };

const card = { background: "#1e293b", borderRadius: 8, padding: 16 } as const;
const chip = (c: string) => ({ background: c, color: "#0f172a", borderRadius: 4, padding: "2px 8px", fontSize: 12, fontWeight: 600 }) as const;

function metrics() {
  const total = rows.length;
  const correct = rows.filter((r) => r.ground_truth === r.verdict.verdict).length;
  const tp = rows.filter((r) => r.verdict.verdict === "true_positive" && r.ground_truth === "true_positive").length;
  const predPos = rows.filter((r) => r.verdict.verdict === "true_positive").length;
  const actPos = rows.filter((r) => r.ground_truth === "true_positive").length;
  const fpAuto = rows.filter((r) => r.verdict.verdict === "false_positive").length;
  const avgMs = rows.reduce((s, r) => s + r.verdict.duration_ms, 0) / total;
  return {
    total, accuracy: correct / total, precision: predPos ? tp / predPos : 0, recall: actPos ? tp / actPos : 0,
    autoClosed: fpAuto / total, avgSec: avgMs / 1000,
  };
}

export default function Page() {
  const [tab, setTab] = useState<"list" | "metrics">("list");
  const [sev, setSev] = useState("all");
  const [ver, setVer] = useState("all");
  const [sel, setSel] = useState<Row | null>(null);
  const [decision, setDecision] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});

  const filtered = useMemo(
    () => rows.filter((r) => (sev === "all" || r.alert.severity === sev) && (ver === "all" || r.verdict.verdict === ver)),
    [sev, ver],
  );
  const m = metrics();
  const pct = (x: number) => (x * 100).toFixed(0) + "%";

  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: 24 }}>
      <h1 style={{ marginTop: 0 }}>🛡️ Blackwall — AI SOC Dashboard <small style={{ fontSize: 12, color: "#94a3b8" }}>(mock өгөгдөл)</small></h1>
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {(["list", "metrics"] as const).map((t) => (
          <button key={t} onClick={() => { setTab(t); setSel(null); }}
            style={{ padding: "8px 16px", borderRadius: 6, border: 0, cursor: "pointer", background: tab === t ? "#3b82f6" : "#334155", color: "white" }}>
            {t === "list" ? "Alert жагсаалт" : "Үзүүлэлтүүд"}
          </button>
        ))}
      </div>

      {tab === "metrics" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
          {[["Нийт alert", String(m.total)], ["Зөв дүгнэлт (accuracy)", pct(m.accuracy)], ["Precision", pct(m.precision)],
            ["Recall", pct(m.recall)], ["Автоматаар хаагдсан (FP)", pct(m.autoClosed)], ["Triage-ийн дундаж хугацаа", m.avgSec.toFixed(1) + " сек"]].map(([k, v]) => (
            <div key={k} style={card}><div style={{ color: "#94a3b8", fontSize: 13 }}>{k}</div><div style={{ fontSize: 32, fontWeight: 700 }}>{v}</div></div>
          ))}
        </div>
      )}

      {tab === "list" && !sel && (
        <div style={card}>
          <div style={{ display: "flex", gap: 12, marginBottom: 12 }}>
            <select value={sev} onChange={(e) => setSev(e.target.value)}>
              <option value="all">Бүх severity</option>
              {["critical", "high", "medium", "low"].map((s) => <option key={s}>{s}</option>)}
            </select>
            <select value={ver} onChange={(e) => setVer(e.target.value)}>
              <option value="all">Бүх дүгнэлт</option>
              {Object.entries(VER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <span style={{ color: "#94a3b8", alignSelf: "center" }}>{filtered.length} alert</span>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr style={{ textAlign: "left", color: "#94a3b8" }}><th>Цаг</th><th>Дүрэм</th><th>Severity</th><th>ATT&CK</th><th>Дүгнэлт</th></tr></thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.alert.alert_id} onClick={() => setSel(r)} style={{ cursor: "pointer", borderTop: "1px solid #334155" }}>
                  <td style={{ padding: 8 }}>{r.alert.timestamp.slice(11, 16)}</td>
                  <td>{r.alert.rule_name}</td>
                  <td><span style={chip(SEV_COLOR[r.alert.severity])}>{r.alert.severity}</span></td>
                  <td>{r.alert.mitre_technique}</td>
                  <td><span style={chip(VER_COLOR[r.verdict.verdict])}>{VER_LABEL[r.verdict.verdict]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "list" && sel && (() => {
        const id = sel.alert.alert_id;
        return (
          <div style={card}>
            <button onClick={() => setSel(null)} style={{ marginBottom: 12 }}>← Буцах</button>
            <h2 style={{ marginTop: 0 }}>{sel.alert.rule_name} <span style={chip(SEV_COLOR[sel.alert.severity])}>{sel.alert.severity}</span></h2>
            <p style={{ color: "#94a3b8" }}>
              Host: {sel.alert.host.name} ({sel.alert.host.ip}) · Хэрэглэгч: {sel.alert.user} · Процесс: {sel.alert.process.parent} → {sel.alert.process.name} · {sel.alert.mitre_technique}
            </p>
            <h3>AI агентын дүгнэлт: <span style={chip(VER_COLOR[sel.verdict.verdict])}>{VER_LABEL[sel.verdict.verdict]}</span> · итгэл {pct(sel.verdict.confidence)}</h3>
            <p>{sel.verdict.summary}</p>
            <h4>Шалтгаан (алхам алхмаар)</h4>
            <ol>{sel.verdict.reasoning.map((s, i) => <li key={i}>{s}</li>)}</ol>
            <h4>Санал болгосон арга хэмжээ</h4>
            {sel.verdict.proposed_actions.length === 0 ? <p>Байхгүй</p> : sel.verdict.proposed_actions.map((a, i) => (
              <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <code>{a.type} → {a.target}</code>
                {decision[id] ? <b>{decision[id]}</b> : <>
                  <button onClick={() => setDecision({ ...decision, [id]: "✅ Зөвшөөрсөн" })} style={{ background: "#22c55e", border: 0, padding: "6px 12px", borderRadius: 4, cursor: "pointer" }}>Зөвшөөрөх</button>
                  <button onClick={() => setDecision({ ...decision, [id]: "❌ Татгалзсан" })} style={{ background: "#ef4444", border: 0, padding: "6px 12px", borderRadius: 4, cursor: "pointer" }}>Татгалзах</button>
                </>}
              </div>
            ))}
            <h4>Шинжээчийн санал: дүгнэлт зөв үү?</h4>
            {feedback[id] ? <b>{feedback[id]}</b> : <>
              <button onClick={() => setFeedback({ ...feedback, [id]: "👍 Зөв гэж тэмдэглэсэн" })}>👍 Зөв</button>{" "}
              <button onClick={() => setFeedback({ ...feedback, [id]: "👎 Буруу гэж тэмдэглэсэн" })}>👎 Буруу</button>
            </>}
            <p style={{ color: "#64748b", fontSize: 12 }}>Зөвшөөрөх/санал товчууд одоогоор зөвхөн дэлгэц дээр ажиллана. Дараа нь Гишүүн 4-ийн зөвшөөрлийн API-тай холбоно.</p>
          </div>
        );
      })()}
    </main>
  );
}
