"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import mock from "../data/alerts.json";
import * as api from "../lib/api";
import type { ActionT, Alert, Detail, Label } from "../lib/types";

const SEV_COLOR: Record<string, string> = { critical: "#ef4444", high: "#f97316", medium: "#eab308", low: "#22c55e" };
const VER_COLOR: Record<string, string> = { true_positive: "#ef4444", false_positive: "#22c55e", needs_human: "#eab308", none: "#64748b" };
const VER_LABEL: Record<string, string> = { true_positive: "Жинхэнэ халдлага", false_positive: "Хуурамч дохио", needs_human: "Хүн шалгана", none: "Шинжлээгүй" };
const ACT_LABEL: Record<string, string> = { pending: "Хүлээгдэж байна", approved: "Зөвшөөрсөн", rejected: "Татгалзсан", executed: "Хэрэгжсэн", failed: "Алдаатай" };
const ACT_TYPE: Record<string, string> = { block_ip: "IP хаах", isolate_host: "Host тусгаарлах", kill_process: "Процесс зогсоох" };

const card = { background: "#1e293b", borderRadius: 8, padding: 16 } as const;
const chip = (c: string) => ({ background: c, color: "#0f172a", borderRadius: 4, padding: "2px 8px", fontSize: 12, fontWeight: 600 }) as const;
const btn = (bg: string) => ({ background: bg, border: 0, padding: "6px 12px", borderRadius: 4, cursor: "pointer", fontWeight: 600 }) as const;

// Backend-ийн verdict нь чөлөөт бүтэцтэй объект тул хамгаалалттай уншина.
const verdictOf = (d?: Detail): Label | null => {
  const v = d?.verdict as Record<string, unknown> | null | undefined;
  const x = v?.verdict ?? v?.label;
  return x === "true_positive" || x === "false_positive" || x === "needs_human" ? x : null;
};
const num = (d: Detail | undefined, k: string): number | null => {
  const x = (d?.verdict as Record<string, unknown> | null | undefined)?.[k];
  return typeof x === "number" ? x : null;
};
const str = (d: Detail | undefined, k: string): string => {
  const x = (d?.verdict as Record<string, unknown> | null | undefined)?.[k];
  return typeof x === "string" ? x : "";
};
const reasons = (d?: Detail): string[] => {
  const r = (d?.verdict as Record<string, unknown> | null | undefined)?.reasoning;
  if (Array.isArray(r)) return r.map(String);
  return typeof r === "string" && r ? [r] : [];
};
const pct = (x: number | null) => (x === null ? "—" : (x * 100).toFixed(0) + "%");
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function mockDetails(): Detail[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (mock as any[]).map((m, i) => ({
    alert: { ...m.alert, label: m.ground_truth, status: "triaged" } as Alert,
    verdict: m.verdict,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    actions: ((m.verdict.proposed_actions || []) as any[]).map((p, j) => ({
      id: 1000 + i * 10 + j, alert_id: m.alert.alert_id, type: p.type, target: p.target, status: "pending", dry_run: true,
    })) as ActionT[],
  }));
}

async function fetchDetails(ids: string[], size = 6): Promise<Detail[]> {
  const out: Detail[] = [];
  for (let i = 0; i < ids.length; i += size) {
    const rs = await Promise.allSettled(ids.slice(i, i + size).map(api.getAlert));
    rs.forEach((r) => { if (r.status === "fulfilled") out.push(r.value); });
  }
  return out;
}

export default function Page() {
  const [mode, setMode] = useState<"init" | "live" | "mock">("init");
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const detailsRef = useRef<Record<string, Detail>>({});
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [updated, setUpdated] = useState("");
  const [tab, setTab] = useState<"list" | "metrics">("list");
  const [sev, setSev] = useState("all");
  const [ver, setVer] = useState("all");
  const [selId, setSelId] = useState<string | null>(null);
  const [analyst, setAnalyst] = useState("analyst");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [fbSent, setFbSent] = useState<Record<string, string>>({});

  useEffect(() => { try { const a = localStorage.getItem("analyst"); if (a) setAnalyst(a); } catch {} }, []);
  const changeAnalyst = (v: string) => { setAnalyst(v); try { localStorage.setItem("analyst", v); } catch {} };

  const store = useCallback((d: Detail) => {
    detailsRef.current = { ...detailsRef.current, [d.alert.alert_id]: d };
    setDetails(detailsRef.current);
    setAlerts((prev) => prev.map((a) => (a.alert_id === d.alert.alert_id ? d.alert : a)));
  }, []);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const list = await api.listAlerts(50);
      const need = list
        .filter((a) => { const d = detailsRef.current[a.alert_id]; return !d || d.alert.status !== a.status; })
        .map((a) => a.alert_id);
      const fetched = await fetchDetails(need);
      const base = mode === "mock" ? {} : detailsRef.current;
      const next = { ...base };
      fetched.forEach((d) => { next[d.alert.alert_id] = d; });
      detailsRef.current = next;
      setDetails(next);
      setAlerts(list);
      setMode("live");
      setErr("");
      setUpdated(new Date().toLocaleTimeString());
    } catch (e) {
      setErr(errMsg(e));
      if (mode !== "live") {
        const md = mockDetails();
        const map: Record<string, Detail> = {};
        md.forEach((d) => { map[d.alert.alert_id] = d; });
        detailsRef.current = map;
        setDetails(map);
        setAlerts(md.map((d) => d.alert));
        setMode("mock");
      }
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible" && mode === "live") load(true); }, 20000);
    return () => clearInterval(t);
  }, [load, mode]);

  const rows = useMemo(() => alerts.map((a) => ({ a, d: details[a.alert_id] })), [alerts, details]);
  const filtered = useMemo(
    () => rows.filter(({ a, d }) =>
      (sev === "all" || a.severity === sev) &&
      (ver === "all" || (verdictOf(d) ?? "none") === ver)),
    [rows, sev, ver],
  );

  const m = useMemo(() => {
    const triaged = rows.filter((r) => verdictOf(r.d));
    const ev = triaged.filter((r) => r.a.label);
    const tp = ev.filter((r) => verdictOf(r.d) === "true_positive" && r.a.label === "true_positive").length;
    const predPos = ev.filter((r) => verdictOf(r.d) === "true_positive").length;
    const actPos = ev.filter((r) => r.a.label === "true_positive").length;
    const correct = ev.filter((r) => verdictOf(r.d) === r.a.label).length;
    const durs = triaged.map((r) => num(r.d, "duration_ms")).filter((x): x is number => x !== null);
    const toks = triaged.map((r) => (num(r.d, "input_tokens") ?? 0) + (num(r.d, "output_tokens") ?? 0)).filter((x) => x > 0);
    const pending = rows.reduce((s, r) => s + (r.d?.actions.filter((x) => x.status === "pending").length ?? 0), 0);
    return {
      total: rows.length, triaged: triaged.length, evaluated: ev.length, pending,
      accuracy: ev.length ? correct / ev.length : null,
      precision: predPos ? tp / predPos : null,
      recall: actPos ? tp / actPos : null,
      autoClosed: triaged.length ? triaged.filter((r) => verdictOf(r.d) === "false_positive").length / triaged.length : null,
      avgSec: durs.length ? durs.reduce((s, x) => s + x, 0) / durs.length / 1000 : null,
      avgTokens: toks.length ? toks.reduce((s, x) => s + x, 0) / toks.length : null,
    };
  }, [rows]);

  const sel = selId ? details[selId] : undefined;
  const selAlert = selId ? alerts.find((a) => a.alert_id === selId) : undefined;

  const open = (id: string) => {
    setSelId(id); setNote("");
    if (mode === "live") api.getAlert(id).then(store).catch((e) => setErr(errMsg(e)));
  };

  async function decide(a: ActionT, kind: "approve" | "reject") {
    const q = `${kind === "approve" ? "Зөвшөөрөх" : "Татгалзах"}: ${ACT_TYPE[a.type] ?? a.type} → ${a.target}${a.dry_run ? " (dry-run)" : ""}?`;
    if (!confirm(q)) return;
    setBusy(`act${a.id}`); setErr("");
    try {
      if (mode === "mock" && sel) {
        store({ ...sel, actions: sel.actions.map((x) => x.id === a.id ? { ...x, status: kind === "approve" ? "approved" : "rejected", decided_by: analyst } : x) });
      } else {
        await (kind === "approve" ? api.approve : api.reject)(a.id, analyst.trim() || "analyst");
        store(await api.getAlert(a.alert_id));
      }
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(""); }
  }

  async function sendFeedback(id: string, correct: boolean) {
    setBusy("fb"); setErr("");
    try {
      if (mode === "live") await api.feedback(id, correct, analyst.trim() || "analyst", note.trim());
      setFbSent((p) => ({ ...p, [id]: correct ? "👍 Зөв гэж тэмдэглэсэн" : "👎 Буруу гэж тэмдэглэсэн" }));
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(""); }
  }

  async function runTriage(id: string) {
    setBusy("triage"); setErr("");
    try { await api.triage(id); store(await api.getAlert(id)); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(""); }
  }

  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: 24 }}>
      <h1 style={{ marginTop: 0 }}>🛡️ Blackwall — AI SOC Dashboard</h1>

      <div style={{ ...card, marginBottom: 12, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 14 }}>
        {mode === "live" && <span style={{ color: "#22c55e" }}>● Backend холбогдсон {updated && `· ${updated}`}</span>}
        {mode === "mock" && <span style={{ color: "#eab308" }}>● Backend-тэй холбогдсонгүй — mock өгөгдөл харуулж байна</span>}
        {mode === "init" && <span style={{ color: "#94a3b8" }}>● Backend-тэй холбогдож байна (үнэгүй сервер 1 минут хүртэл сэрдэг)…</span>}
        <button onClick={() => load()} disabled={loading} style={btn("#334155")}>{loading ? "Ачаалж байна…" : "⟳ Шинэчлэх"}</button>
        <span style={{ marginLeft: "auto", color: "#94a3b8" }}>Шинжээч:</span>
        <input value={analyst} onChange={(e) => changeAnalyst(e.target.value)} style={{ width: 120 }} />
      </div>
      {err && <div style={{ ...card, marginBottom: 12, background: "#450a0a", fontSize: 13, wordBreak: "break-word" }}>⚠️ {err}</div>}

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {(["list", "metrics"] as const).map((t) => (
          <button key={t} onClick={() => { setTab(t); setSelId(null); }}
            style={{ padding: "8px 16px", borderRadius: 6, border: 0, cursor: "pointer", background: tab === t ? "#3b82f6" : "#334155", color: "white" }}>
            {t === "list" ? "Alert жагсаалт" : "Үзүүлэлтүүд"}
          </button>
        ))}
      </div>

      {tab === "metrics" && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
            {[["Нийт alert", String(m.total)], ["Шинжилсэн", String(m.triaged)], ["Хүлээгдэж буй арга хэмжээ", String(m.pending)],
              ["Зөв дүгнэлт (accuracy)", pct(m.accuracy)], ["Precision", pct(m.precision)], ["Recall", pct(m.recall)],
              ["Автоматаар хаагдсан (FP)", pct(m.autoClosed)], ["Triage-ийн дундаж хугацаа", m.avgSec === null ? "—" : m.avgSec.toFixed(1) + " сек"],
              ["Дундаж токен / alert", m.avgTokens === null ? "—" : Math.round(m.avgTokens).toLocaleString()]].map(([k, v]) => (
              <div key={k} style={card}><div style={{ color: "#94a3b8", fontSize: 13 }}>{k}</div><div style={{ fontSize: 32, fontWeight: 700 }}>{v}</div></div>
            ))}
          </div>
          <p style={{ color: "#94a3b8", fontSize: 13 }}>
            Accuracy / precision / recall нь шошготой (label) {m.evaluated} alert дээр тооцогдсон. Шошготой alert байхгүй бол "—" гарна.
          </p>
        </>
      )}

      {tab === "list" && !selId && (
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
          {filtered.length === 0 ? <p style={{ color: "#94a3b8" }}>{loading ? "Ачаалж байна…" : "Alert алга."}</p> : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead><tr style={{ textAlign: "left", color: "#94a3b8" }}><th>Цаг</th><th>Дүрэм</th><th>Severity</th><th>ATT&CK</th><th>Дүгнэлт</th><th>Төлөв</th></tr></thead>
              <tbody>
                {filtered.map(({ a, d }) => {
                  const v = verdictOf(d) ?? "none";
                  return (
                    <tr key={a.alert_id} onClick={() => open(a.alert_id)} style={{ cursor: "pointer", borderTop: "1px solid #334155" }}>
                      <td style={{ padding: 8 }}>{(a.timestamp || "").slice(11, 16)}</td>
                      <td>{a.rule_name}</td>
                      <td><span style={chip(SEV_COLOR[a.severity] ?? "#64748b")}>{a.severity}</span></td>
                      <td>{a.mitre_technique ?? "—"}</td>
                      <td><span style={chip(VER_COLOR[v])}>{VER_LABEL[v]}</span></td>
                      <td style={{ color: "#94a3b8" }}>{a.status ?? ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "list" && selId && selAlert && (() => {
        const v = verdictOf(sel);
        const conf = num(sel, "confidence");
        // Дахин шинжлүүлэхэд хуучин дүгнэлтийн хүлээгдэж буй үйлдлүүд үлддэг тул зөвхөн хамгийн сүүлийн
        // дүгнэлтийнхийг (болон шийдвэрлэгдсэн бүх үйлдлийг) харуулна.
        const vid = num(sel, "id");
        const actions = (sel?.actions ?? []).filter(
          (a) => vid === null || a.verdict_id == null || a.verdict_id === vid || a.status !== "pending");
        const model = str(sel, "model");
        const tokIn = num(sel, "input_tokens"), tokOut = num(sel, "output_tokens");
        const tools = num(sel, "tool_calls"), dur = num(sel, "duration_ms");
        return (
          <div style={card}>
            <button onClick={() => setSelId(null)} style={{ marginBottom: 12 }}>← Буцах</button>
            <h2 style={{ marginTop: 0 }}>{selAlert.rule_name} <span style={chip(SEV_COLOR[selAlert.severity] ?? "#64748b")}>{selAlert.severity}</span></h2>
            <p style={{ color: "#94a3b8" }}>
              Host: {selAlert.host.name} ({selAlert.host.ip ?? "—"}) · Хэрэглэгч: {selAlert.user ?? "—"} · Процесс: {selAlert.process?.parent ?? "?"} → {selAlert.process?.name ?? "?"} · {selAlert.mitre_technique ?? "—"} · {selAlert.count ?? 1} удаа
            </p>
            {selAlert.process?.cmdline && <pre style={{ background: "#0f172a", padding: 8, borderRadius: 4, overflowX: "auto", fontSize: 12 }}>{selAlert.process.cmdline}</pre>}
            {(selAlert.network?.src_ip || selAlert.network?.dst_ip || selAlert.file_hash) && (
              <p style={{ color: "#94a3b8", fontSize: 13 }}>
                Сүлжээ: {selAlert.network?.src_ip ?? "—"} → {selAlert.network?.dst_ip ?? "—"} · Hash: {selAlert.file_hash ?? "—"}
              </p>
            )}

            <h3>
              AI агентын дүгнэлт:{" "}
              {v ? <span style={chip(VER_COLOR[v])}>{VER_LABEL[v]}</span> : <span style={chip(VER_COLOR.none)}>Шинжлээгүй</span>}
              {conf !== null && <> · итгэл {pct(conf)}</>}
            </h3>
            {sel?.verdict ? (
              <>
                {str(sel, "summary") && <p>{str(sel, "summary")}</p>}
                <p style={{ color: "#94a3b8", fontSize: 13 }}>
                  Загвар: {model || "— (stub)"}
                  {tools !== null && <> · {tools} tool дуудлага</>}
                  {tokIn !== null && tokOut !== null && (tokIn > 0 || tokOut > 0) && <> · {tokIn} / {tokOut} токен (оролт / гаралт)</>}
                  {dur !== null && <> · {(dur / 1000).toFixed(1)} сек</>}
                </p>
                {reasons(sel).length > 0 && (<><h4>Шалтгаан (алхам алхмаар)</h4><ol>{reasons(sel).map((s, i) => <li key={i}>{s}</li>)}</ol></>)}
              </>
            ) : (
              <p style={{ color: "#94a3b8" }}>Энэ alert-ийг агент хараахан шинжлээгүй байна.</p>
            )}
            {mode === "live" && (
              <button onClick={() => runTriage(selId)} disabled={busy === "triage"} style={btn("#3b82f6")}>
                {busy === "triage" ? "Агент шинжилж байна (1-5 минут хүртэл)…" : sel?.verdict ? "↻ Дахин шинжлүүлэх" : "AI-аар шинжлүүлэх"}
              </button>
            )}

            <h4>Санал болгосон арга хэмжээ</h4>
            {actions.length === 0 ? <p style={{ color: "#94a3b8" }}>Байхгүй</p> : actions.map((a) => (
              <div key={a.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
                <code>{ACT_TYPE[a.type] ?? a.type} → {a.target}</code>
                {a.dry_run && <span style={chip("#64748b")}>dry-run</span>}
                {a.status === "pending" ? (
                  <>
                    <button disabled={busy === `act${a.id}`} onClick={() => decide(a, "approve")} style={btn("#22c55e")}>Зөвшөөрөх</button>
                    <button disabled={busy === `act${a.id}`} onClick={() => decide(a, "reject")} style={btn("#ef4444")}>Татгалзах</button>
                  </>
                ) : (
                  <b>{ACT_LABEL[a.status] ?? a.status}{a.decided_by ? ` · ${a.decided_by}` : ""}{a.result ? ` · ${a.result}` : ""}</b>
                )}
              </div>
            ))}

            <h4>Шинжээчийн санал: дүгнэлт зөв үү?</h4>
            {fbSent[selId] ? <b>{fbSent[selId]}</b> : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <input placeholder="Тайлбар (заавал биш)" value={note} onChange={(e) => setNote(e.target.value)} style={{ minWidth: 240 }} />
                <button disabled={busy === "fb"} onClick={() => sendFeedback(selId, true)}>👍 Зөв</button>
                <button disabled={busy === "fb"} onClick={() => sendFeedback(selId, false)}>👎 Буруу</button>
              </div>
            )}
            {mode === "mock" && <p style={{ color: "#64748b", fontSize: 12 }}>Mock горим: товчууд зөвхөн дэлгэц дээр ажиллана.</p>}
          </div>
        );
      })()}
    </main>
  );
}
