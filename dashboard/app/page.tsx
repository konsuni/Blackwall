"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import mock from "../data/alerts.json";
import * as api from "../lib/api";
import type { ActionT, Alert, Detail } from "../lib/types";
import { ACT_TYPE, SEV_LABEL, VER_LABEL, ago, currentActions, fmtTime, initials, vOf, type V } from "../lib/format";
import Wall from "../components/Wall";
import AlertDrawer from "../components/AlertDrawer";
import Metrics from "../components/Metrics";
import { CountUp, Kbd, Logo, Sev, Toasts, Verdict, type Toast } from "../components/ui";

type Mode = "init" | "live" | "mock";
type Row = { a: Alert; d?: Detail };

const errMsg = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  if (/Failed to fetch|aborted|NetworkError/i.test(m))
    return `${api.API_BASE} хаягтай холбогдож чадсангүй. Үнэгүй сервер сэрэхэд 1 минут хүртэл болдог тул түр хүлээгээд дахин ачаална уу. Удаан үргэлжилбэл энэ хаягийг backend-ийн CORS_ORIGINS-д нэмнэ үү.`;
  return m;
};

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

const FILTERS: ("all" | V)[] = ["all", "needs_human", "true_positive", "false_positive", "none"];

export default function Page() {
  const [mode, setMode] = useState<Mode>("init");
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const detailsRef = useRef<Record<string, Detail>>({});
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<"list" | "metrics">("list");
  const [sev, setSev] = useState("all");
  const [ver, setVer] = useState<"all" | V>("all");
  const [q, setQ] = useState("");
  const [selId, setSelId] = useState<string | null>(null);
  const [cursor, setCursor] = useState(-1);
  const [analyst, setAnalyst] = useState("analyst");
  const [busy, setBusy] = useState("");
  const [fbSent, setFbSent] = useState<Record<string, string>>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const seen = useRef<Set<string> | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const toast = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    setToasts((t) => [...t.slice(-3), { id: Date.now() + Math.random(), text, tone }]);
  }, []);

  useEffect(() => { try { const a = localStorage.getItem("analyst"); if (a) setAnalyst(a); } catch {} }, []);
  const changeAnalyst = (v: string) => { setAnalyst(v); try { localStorage.setItem("analyst", v); } catch {} };
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);

  const store = useCallback((d: Detail) => {
    detailsRef.current = { ...detailsRef.current, [d.alert.alert_id]: d };
    setDetails(detailsRef.current);
    setAlerts((prev) => prev.map((a) => (a.alert_id === d.alert.alert_id ? d.alert : a)));
  }, []);

  const markNew = useCallback((ids: string[]) => {
    if (seen.current === null) { seen.current = new Set(ids); return; }
    const fresh = ids.filter((id) => !seen.current!.has(id));
    ids.forEach((id) => seen.current!.add(id));
    if (!fresh.length) return;
    setNewIds(new Set(fresh));
    setTimeout(() => setNewIds(new Set()), 4000);
    toast(fresh.length === 1 ? "Шинэ alert ирлээ" : `${fresh.length} шинэ alert ирлээ`, "warn");
  }, [toast]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const list = await api.listAlerts(50);
      const need = list
        .filter((a) => { const d = detailsRef.current[a.alert_id]; return !d || d.alert.status !== a.status; })
        .map((a) => a.alert_id);
      const fetched = await fetchDetails(need);
      const next = { ...(mode === "mock" ? {} : detailsRef.current) };
      fetched.forEach((d) => { next[d.alert.alert_id] = d; });
      detailsRef.current = next;
      setDetails(next);
      setAlerts(list);
      if (mode === "mock") seen.current = null;
      markNew(list.map((a) => a.alert_id));
      setMode("live");
      setErr("");
      setUpdatedAt(Date.now());
    } catch (e) {
      setErr(errMsg(e));
      if (mode !== "live") {
        const md = mockDetails();
        const map: Record<string, Detail> = {};
        md.forEach((d) => { map[d.alert.alert_id] = d; });
        detailsRef.current = map;
        setDetails(map);
        setAlerts(md.map((d) => d.alert));
        markNew(md.map((d) => d.alert.alert_id));
        setMode("mock");
      }
    } finally {
      setLoading(false);
    }
  }, [mode, markNew]);

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible" && mode === "live") load(true); }, 20000);
    return () => clearInterval(t);
  }, [load, mode]);

  const rows: Row[] = useMemo(() => alerts.map((a) => ({ a, d: details[a.alert_id] })), [alerts, details]);
  const byTime = useMemo(() => [...rows].sort((x, y) => (x.a.timestamp < y.a.timestamp ? -1 : 1)), [rows]);
  const count = useCallback((v: V) => rows.filter((r) => vOf(r.d) === v).length, [rows]);
  const needle = q.trim().toLowerCase();
  const matches = useCallback((r: Row) =>
    (sev === "all" || r.a.severity === sev) &&
    (ver === "all" || vOf(r.d) === ver) &&
    (!needle || [r.a.rule_name, r.a.host?.name, r.a.host?.ip, r.a.user, r.a.mitre_technique, r.a.process?.name]
      .some((x) => x?.toLowerCase().includes(needle))), [sev, ver, needle]);
  const filtered = useMemo(() => rows.filter(matches), [rows, matches]);
  const pending = useMemo(() => rows.reduce((s, r) => s + (currentActions(r.d).filter((x) => x.status === "pending").length), 0), [rows]);
  const tp = count("true_positive");
  const human = count("needs_human");

  const sel = selId ? details[selId] : undefined;
  const selAlert = selId ? alerts.find((a) => a.alert_id === selId) : undefined;
  const selIdx = selId ? filtered.findIndex((r) => r.a.alert_id === selId) : -1;

  const open = useCallback((id: string) => {
    setSelId(id);
    if (mode === "live") api.getAlert(id).then(store).catch((e) => setErr(errMsg(e)));
  }, [mode, store]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ["INPUT", "SELECT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName);
      if (e.key === "/" && !typing) { e.preventDefault(); setTab("list"); search.current?.focus(); return; }
      if (typing || selId || tab !== "list") return;
      if (e.key === "j") setCursor((c) => Math.min(filtered.length - 1, c + 1));
      if (e.key === "k") setCursor((c) => Math.max(0, c - 1));
      if (e.key === "Enter" && filtered[cursor]) open(filtered[cursor].a.alert_id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtered, cursor, selId, tab, open]);

  useEffect(() => {
    if (cursor >= 0) document.querySelector(`[data-row="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  async function decide(a: ActionT, kind: "approve" | "reject") {
    setBusy(`act${a.id}`); setErr("");
    const what = `${ACT_TYPE[a.type] ?? a.type}, ${a.target}`;
    try {
      if (mode === "mock" && sel) {
        store({ ...sel, actions: sel.actions.map((x) => x.id === a.id ? { ...x, status: kind === "approve" ? "approved" : "rejected", decided_by: analyst } : x) });
      } else {
        await (kind === "approve" ? api.approve : api.reject)(a.id, analyst.trim() || "analyst");
        store(await api.getAlert(a.alert_id));
      }
      toast(kind === "approve" ? `Зөвшөөрлөө: ${what}` : `Татгалзлаа: ${what}`, kind === "approve" ? "ok" : "warn");
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusy(""); }
  }

  async function sendFeedback(id: string, correct: boolean, note: string) {
    setBusy("fb");
    try {
      if (mode === "live") await api.feedback(id, correct, analyst.trim() || "analyst", note.trim());
      setFbSent((p) => ({ ...p, [id]: correct ? "Зөв гэж тэмдэглэлээ." : "Буруу гэж тэмдэглэлээ. Агентыг сайжруулахад ашиглана." }));
      toast("Санал хадгалагдлаа");
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusy(""); }
  }

  async function runTriage(id: string) {
    setBusy("triage");
    try {
      await api.triage(id);
      const d = await api.getAlert(id);
      store(d);
      toast(`Шинжилгээ дууслаа: ${VER_LABEL[vOf(d)]}`, vOf(d) === "true_positive" ? "err" : "ok");
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusy(""); }
  }

  const tabsRef = useRef<HTMLDivElement>(null);
  const [ink, setInk] = useState({ x: 0, w: 0 });
  useLayoutEffect(() => {
    const el = tabsRef.current?.querySelector<HTMLElement>(".tab.on");
    if (el) setInk({ x: el.offsetLeft, w: el.offsetWidth });
  }, [tab, rows.length, pending]);

  const headline = !rows.length
    ? (loading ? "Хананд ирсэн alert-уудыг уншиж байна" : "Одоогоор alert ирээгүй байна")
    : null;

  return (
    <div className="app" style={{ "--threat": Math.min(1, tp / 6) } as React.CSSProperties}>
      <header className="appbar">
        <div className="appbar-in">
          <a className="brand" href="#" onClick={(e) => { e.preventDefault(); setTab("list"); setSelId(null); }}>
            <Logo /><span>Blackwall</span>
          </a>
          <nav className="tabs" ref={tabsRef}>
            <button className={`tab ${tab === "list" ? "on" : ""}`} onClick={() => { setTab("list"); setSelId(null); }}>
              Alert-ууд {human > 0 && <span className="badge">{human}</span>}
            </button>
            <button className={`tab ${tab === "metrics" ? "on" : ""}`} onClick={() => { setTab("metrics"); setSelId(null); }}><span className="long">Агентын үнэлгээ</span><span className="short">Үнэлгээ</span></button>
            <span className="tab-ink" style={{ transform: `translateX(${ink.x}px)`, width: ink.w }} aria-hidden />
          </nav>
          <div className="appbar-right">
            <span className={`status ${mode}`} role="status">
              <span className="dot" aria-hidden />
              <span>{mode === "live" ? "Шууд" : mode === "mock" ? "Жишээ өгөгдөл" : "Холбогдож байна"}</span>
              {mode === "live" && updatedAt && <span className="dim">{ago(new Date(updatedAt).toISOString(), now)}</span>}
            </span>
            <button className={`icon-btn ${loading ? "spinning" : ""}`} onClick={() => load()} disabled={loading} aria-label="Дахин ачаалах" title="Дахин ачаалах">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <label className="who-chip" title="Шийдвэр гаргаж буй шинжээчийн нэр">
              <span className="avatar">{initials(analyst)}</span>
              <input className="who-input" value={analyst} onChange={(e) => changeAnalyst(e.target.value)} aria-label="Шинжээчийн нэр" />
            </label>
          </div>
        </div>
      </header>

      <main className="shell">
        {mode === "mock" && <p className="notice" role="alert">Жишээ өгөгдөл харуулж байна, эндээс өгсөн шийдвэр хадгалагдахгүй. {err}</p>}
        {err && mode !== "mock" && <p className="notice err" role="alert">{err}</p>}

        <section className="hero" aria-label="Alert-ын хана">
          <div className="hero-copy">
            {headline ? <h1 className="hero-h">{headline}<span className="caret" /></h1> : (
              <h1 className="hero-h">
                {tp > 0
                  ? <><span className="hot"><CountUp value={tp} /> халдлага</span> хананд баригдлаа</>
                  : human > 0 ? <><span className="warm"><CountUp value={human} /> alert</span> таны шийдвэрийг хүлээж байна</>
                  : <>Бүх alert шийдэгдсэн</>}
              </h1>
            )}
            {rows.length > 0 && (
              <p className="hero-sub">
                Сүүлийн {rows.length} alert-аас агент {count("false_positive")}-г хуурамч гэж хааж, {human}-г танд үлдээсэн.
                {pending > 0 && <> <button className="link" onClick={() => setVer("needs_human")}>{pending} арга хэмжээ батлахыг хүлээж байна.</button></>}
              </p>
            )}
          </div>
          <Wall rows={byTime} matches={matches} selId={selId} newIds={newIds} scanning={loading || busy === "triage"} onOpen={(id) => { setTab("list"); open(id); }} />
          <div className="wall-foot">
            <span>{byTime[0] ? fmtTime(byTime[0].a.timestamp).t : ""}</span>
            <ul className="legend">
              <li><i className="sw v-true_positive" />Жинхэнэ халдлага</li>
              <li><i className="sw v-needs_human" />Хүн шалгах</li>
              <li><i className="sw v-false_positive" />Хуурамч дохио</li>
              <li><i className="sw v-none" />Шинжлээгүй</li>
              <li>Өндөр нь ноцтой байдал</li>
            </ul>
            <span>{byTime.length ? fmtTime(byTime[byTime.length - 1].a.timestamp).t : ""}</span>
          </div>
        </section>

        {tab === "metrics" ? <Metrics rows={rows} pending={pending} /> : (
          <section className="queue">
            <div className="filters">
              <div className="seg" role="group" aria-label="Дүгнэлтээр шүүх">
                {FILTERS.map((k) => (
                  <button key={k} className={ver === k ? "on" : ""} aria-pressed={ver === k} onClick={() => { setVer(k); setCursor(-1); }}>
                    {k !== "all" && <i className={`sw v-${k}`} />}
                    {k === "all" ? "Бүгд" : VER_LABEL[k]}
                    <span className="n">{k === "all" ? rows.length : count(k)}</span>
                  </button>
                ))}
              </div>
              <div className="filters-r">
                <label className="search">
                  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                  <input ref={search} value={q} onChange={(e) => { setQ(e.target.value); setCursor(-1); }} placeholder="Дүрэм, host, хэрэглэгч, IP" aria-label="Хайх"
                    onKeyDown={(e) => { if (e.key === "Escape") { setQ(""); e.currentTarget.blur(); } }} />
                  <Kbd>/</Kbd>
                </label>
                <select className="input" value={sev} onChange={(e) => setSev(e.target.value)} aria-label="Түвшингээр шүүх">
                  <option value="all">Бүх түвшин</option>
                  {["critical", "high", "medium", "low"].map((s) => <option key={s} value={s}>{SEV_LABEL[s]}</option>)}
                </select>
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="empty">
                {loading ? <span className="caret">Ачаалж байна</span> : (
                  <>
                    <p>Энэ шүүлтүүрт тохирох alert алга.</p>
                    <button className="btn quiet" onClick={() => { setVer("all"); setSev("all"); setQ(""); }}>Шүүлтүүр арилгах</button>
                  </>
                )}
              </div>
            ) : (
              <table className="tbl">
                <thead><tr><th>Цаг</th><th>Alert</th><th>Түвшин</th><th className="hide-sm">ATT&amp;CK</th><th>AI дүгнэлт</th></tr></thead>
                <tbody>
                  {filtered.map(({ a, d }, i) => {
                    const t = fmtTime(a.timestamp);
                    const v = vOf(d);
                    const pend = currentActions(d).some((x) => x.status === "pending");
                    return (
                      <tr key={a.alert_id} data-row={i} tabIndex={0}
                        className={`r-${v} ${cursor === i ? "cursor" : ""} ${selId === a.alert_id ? "open" : ""} ${newIds.has(a.alert_id) ? "fresh" : ""}`}
                        onClick={() => { setCursor(i); open(a.alert_id); }}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(a.alert_id); } }}>
                        <td className="t">{t.t}<small>{ago(a.timestamp, now)}</small></td>
                        <td>
                          <span className="rule">{a.rule_name}</span>
                          <span className="who">{a.user ? `${a.user}@` : ""}{a.host?.name}</span>
                        </td>
                        <td><Sev s={a.severity} /></td>
                        <td className="hide-sm code dim">{a.mitre_technique ?? "—"}</td>
                        <td>
                          <Verdict v={v} />
                          {pend && <span className="pend">Арга хэмжээ хүлээж байна</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <p className="keys dim"><Kbd>J</Kbd><Kbd>K</Kbd> мөр сонгох <Kbd>Enter</Kbd> нээх <Kbd>/</Kbd> хайх</p>
          </section>
        )}
      </main>

      {selId && selAlert && (
        <AlertDrawer
          alert={selAlert}
          detail={sel}
          live={mode === "live"}
          busy={busy}
          feedbackSent={fbSent[selId]}
          onClose={() => setSelId(null)}
          onPrev={selIdx > 0 ? () => { setCursor(selIdx - 1); open(filtered[selIdx - 1].a.alert_id); } : undefined}
          onNext={selIdx >= 0 && selIdx < filtered.length - 1 ? () => { setCursor(selIdx + 1); open(filtered[selIdx + 1].a.alert_id); } : undefined}
          onTriage={() => runTriage(selId)}
          onDecide={decide}
          onFeedback={(c, n) => sendFeedback(selId, c, n)}
        />
      )}

      <Toasts items={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </div>
  );
}
