"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import type { ActionT } from "../../lib/types";
import { useFeed, errMsg, type Mode } from "../../lib/useFeed";
import {
  ACT_TYPE, SEV_LABEL, VER_LABEL, aiFailure, ago, currentActions, dvOf, failureFix, failureWhy, fmtTime, initials, vOf, type DV, type Failure,
} from "../../lib/format";
import { Wall, type Row } from "../../components/AlertWall";
import AlertDrawer from "../../components/AlertDrawer";
import ActionsInbox from "../../components/ActionsInbox";
import Metrics from "../../components/Metrics";
import { Brand, CountUp, Kbd, Sev, Toasts, Verdict, type Toast } from "../../components/ui";

type Tab = "alerts" | "actions" | "metrics";
const FILTERS: ("all" | DV)[] = ["all", "needs_human", "true_positive", "false_positive", "failed", "none"];

function causesOf(failures: Failure[]) {
  const by = new Map<string, { f: Failure; n: number }>();
  failures.forEach((f) => {
    const k = f.kind === "stub" ? "stub" : `${f.provider}:${f.code}`;
    const c = by.get(k);
    if (c) c.n += 1; else by.set(k, { f, n: 1 });
  });
  return [...by.values()].sort((a, b) => b.n - a.n);
}

export default function Console() {
  const [mode, setMode] = useState<Mode | null>(null);
  const feed = useFeed(mode);
  const { alerts, details, phase, err, updatedAt, stale, waitSec, loadingIds, refreshing, load, put } = feed;

  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<Tab>("alerts");
  const [sev, setSev] = useState("all");
  const [ver, setVer] = useState<"all" | DV>("all");
  const [q, setQ] = useState("");
  const [selId, setSelId] = useState<string | null>(null);
  const [cursor, setCursor] = useState(-1);
  const [analyst, setAnalyst] = useState("analyst");
  const [busy, setBusy] = useState("");
  const [fbSent, setFbSent] = useState<Record<string, string>>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const wanted = useRef<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setMode(p.has("demo") ? "demo" : "live");
    wanted.current = p.get("alert");
    const t = p.get("tab");
    if (t === "actions" || t === "metrics") setTab(t);
    try { const a = localStorage.getItem("analyst"); if (a) setAnalyst(a); } catch { /* private mode */ }
  }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);

  const toast = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    setToasts((t) => [...t.slice(-3), { id: Date.now() + Math.random(), text, tone }]);
  }, []);
  const changeAnalyst = (v: string) => { setAnalyst(v); try { localStorage.setItem("analyst", v); } catch { /* private mode */ } };
  const who = () => analyst.trim() || "analyst";

  useEffect(() => {
    if (phase !== "ready" || !alerts.length) return;
    const ids = alerts.map((a) => a.alert_id);
    if (seen.current === null) { seen.current = new Set(ids); return; }
    const fresh = ids.filter((id) => !seen.current!.has(id));
    ids.forEach((id) => seen.current!.add(id));
    if (!fresh.length) return;
    setNewIds(new Set(fresh));
    setTimeout(() => setNewIds(new Set()), 4000);
    toast(fresh.length === 1 ? "Шинэ alert ирлээ" : `${fresh.length} шинэ alert ирлээ`, "warn");
  }, [alerts, phase, toast]);

  useEffect(() => {
    if (phase === "ready" && wanted.current && alerts.some((a) => a.alert_id === wanted.current)) {
      setSelId(wanted.current);
      wanted.current = null;
    }
  }, [phase, alerts]);

  const rows: Row[] = useMemo(() => alerts.map((a) => ({ a, d: details[a.alert_id] })), [alerts, details]);
  const byTime = useMemo(() => [...rows].sort((x, y) => (x.a.timestamp < y.a.timestamp ? -1 : 1)), [rows]);
  const newestFirst = useMemo(() => [...byTime].reverse(), [byTime]);
  const count = useCallback((v: DV) => rows.filter((r) => dvOf(r.d) === v).length, [rows]);
  const failures = useMemo(() => rows.map((r) => aiFailure(r.d)).filter((f): f is Failure => !!f), [rows]);
  const causes = useMemo(() => causesOf(failures), [failures]);
  const loadingVerdicts = rows.filter((r) => !r.d && loadingIds.has(r.a.alert_id)).length;
  const needle = q.trim().toLowerCase();
  const matches = useCallback((r: Row) =>
    (sev === "all" || r.a.severity === sev) &&
    (ver === "all" || dvOf(r.d) === ver) &&
    (!needle || [r.a.rule_name, r.a.host?.name, r.a.host?.ip, r.a.user, r.a.mitre_technique, r.a.process?.name]
      .some((x) => x?.toLowerCase().includes(needle))), [sev, ver, needle]);
  const filtered = useMemo(() => newestFirst.filter(matches), [newestFirst, matches]);
  const pending = useMemo(() => rows.reduce((s, r) => s + currentActions(r.d).filter((x) => x.status === "pending").length, 0), [rows]);
  const tp = count("true_positive"), fp = count("false_positive"), human = count("needs_human") + count("failed");

  const sel = selId ? details[selId] : undefined;
  const selAlert = selId ? alerts.find((a) => a.alert_id === selId) : undefined;
  const selIdx = selId ? filtered.findIndex((r) => r.a.alert_id === selId) : -1;

  const open = useCallback((id: string) => {
    setSelId(id);
    if (mode === "live") api.getAlert(id).then(put).catch(() => { /* keep what we have */ });
  }, [mode, put]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ["INPUT", "SELECT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName);
      if (e.key === "/" && !typing) { e.preventDefault(); setTab("alerts"); setTimeout(() => search.current?.focus()); return; }
      if (typing || selId || tab !== "alerts") return;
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
    setBusy(`act${a.id}`);
    const what = `${ACT_TYPE[a.type] ?? a.type}, ${a.target}`;
    try {
      const d = details[a.alert_id];
      if (mode === "demo" && d) {
        put({ ...d, actions: d.actions.map((x) => x.id === a.id ? {
          ...x, status: kind === "approve" ? "executed" : "rejected", decided_by: who(), decided_at: new Date().toISOString(),
          result: kind === "approve" ? "DRY RUN: туршилтын горим, бодитоор хэрэгжээгүй" : null,
        } : x) });
      } else {
        await (kind === "approve" ? api.approve : api.reject)(a.id, who());
        put(await api.getAlert(a.alert_id));
      }
      toast(kind === "approve" ? `Зөвшөөрлөө: ${what}` : `Татгалзлаа: ${what}`, kind === "approve" ? "ok" : "warn");
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusy(""); }
  }

  async function sendFeedback(id: string, correct: boolean, note: string) {
    setBusy("fb");
    try {
      if (mode === "live") await api.feedback(id, correct, who(), note.trim());
      setFbSent((p) => ({ ...p, [id]: correct ? "Зөв гэж тэмдэглэлээ." : "Буруу гэж тэмдэглэлээ. Агентыг сайжруулахад ашиглана." }));
      toast("Санал хадгалагдлаа");
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusy(""); }
  }

  async function retriageFailed() {
    const ids = rows.filter((r) => aiFailure(r.d)).map((r) => r.a.alert_id);
    let ok = 0;
    setBulk({ done: 0, total: ids.length });
    try {
      for (const [i, id] of ids.entries()) {
        await api.triage(id);
        const d = await api.getAlert(id);
        put(d);
        const f = aiFailure(d);
        if (f && f.kind === "error" && (f.code === "401" || f.code === "403")) {
          toast(`${failureWhy(f)}. Түлхүүрээ шинэчилсний дараа дахин оролдоно уу.`, "err");
          return;
        }
        if (!f) ok += 1;
        setBulk({ done: i + 1, total: ids.length });
      }
      toast(ok === ids.length ? `${ok} alert амжилттай шинжлэгдлээ` : `${ok} / ${ids.length} alert шинжлэгдлээ, үлдсэн нь дахин алдаа өгсөн`, ok === ids.length ? "ok" : "err");
    } catch (e) { toast(errMsg(e), "err"); } finally { setBulk(null); }
  }

  async function runTriage(id: string) {
    setBusy("triage");
    try {
      await api.triage(id);
      const d = await api.getAlert(id);
      put(d);
      const f = aiFailure(d);
      toast(f ? `AI ажиллаж чадсангүй: ${failureWhy(f)}` : `Шинжилгээ дууслаа: ${VER_LABEL[vOf(d)]}`, f ? "err" : vOf(d) === "true_positive" ? "warn" : "ok");
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusy(""); }
  }

  const tabsRef = useRef<HTMLDivElement>(null);
  const [ink, setInk] = useState({ x: 0, w: 0 });
  useLayoutEffect(() => {
    const el = tabsRef.current?.querySelector<HTMLElement>(".tab.on");
    if (el) setInk({ x: el.offsetLeft, w: el.offsetWidth });
  }, [tab, human, pending, mode]);

  const goTab = (t: Tab) => { setTab(t); setSelId(null); };
  const ready = phase === "ready";
  const fixFor = causes.find((c) => c.f.kind === "error")?.f ?? causes[0]?.f;

  const headline = loadingVerdicts > 0 && rows.every((r) => !r.d || loadingIds.has(r.a.alert_id))
    ? <>Alert-уудын дүгнэлтийг уншиж байна</>
    : human > 0
    ? <><CountUp value={human} /> alert таны шийдвэрийг хүлээж байна</>
    : pending > 0 ? <><CountUp value={pending} /> арга хэмжээ таны зөвшөөрлийг хүлээж байна</>
    : <>Шийдэх alert алга</>;

  return (
    <div className="console">
      <header className="topbar">
        <div className="topbar-in">
          <Brand />
          <nav className="tabs" ref={tabsRef} aria-label="Консол">
            <button className={`tab ${tab === "alerts" ? "on" : ""}`} onClick={() => goTab("alerts")}>
              Alert-ууд {human > 0 && <span className="badge human">{human}</span>}
            </button>
            <button className={`tab ${tab === "actions" ? "on" : ""}`} onClick={() => goTab("actions")}>
              Арга хэмжээ {pending > 0 && <span className="badge">{pending}</span>}
            </button>
            <button className={`tab ${tab === "metrics" ? "on" : ""}`} onClick={() => goTab("metrics")}>Үнэлгээ</button>
            <span className="tab-ink" style={{ transform: `translateX(${ink.x}px)`, width: ink.w }} aria-hidden />
          </nav>
          <div className="topbar-right">
            <span className={`status ${mode === "demo" ? "demo" : ready && !stale && !err ? "live" : err ? "down" : "wait"}`} role="status">
              <span className="dot" aria-hidden />
              <span>{mode === "demo" ? "Жишээ өгөгдөл" : err && ready ? "Холболт тасарсан" : ready && !stale ? "Шууд" : "Холбогдож байна"}</span>
              {mode === "live" && ready && updatedAt && <span className="dim hide-sm">{ago(new Date(updatedAt).toISOString(), now)}</span>}
            </span>
            {mode === "live" && (
              <button className={`icon-btn ${refreshing ? "spinning" : ""}`} onClick={() => load()} disabled={refreshing} aria-label="Дахин ачаалах" title="Дахин ачаалах">
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            )}
            <label className="who-chip" title="Шийдвэр гаргаж буй шинжээчийн нэр">
              <span className="avatar">{initials(analyst)}</span>
              <input className="who-input" value={analyst} onChange={(e) => changeAnalyst(e.target.value)} aria-label="Шинжээчийн нэр" />
            </label>
          </div>
        </div>
      </header>

      <main className="shell">
        {mode === "demo" && (
          <p className="notice">
            Жишээ өгөгдөл харуулж байна. Таны шийдвэр зөвхөн энэ хуудсанд хадгалагдана. <a href="/console/">Шууд өгөгдөл рүү шилжих</a>
          </p>
        )}
        {mode === "live" && ready && err && (
          <p className="notice err" role="alert">
            {err} {stale && updatedAt ? `Сүүлд ${ago(new Date(updatedAt).toISOString(), now)} хадгалсан өгөгдлийг харуулж байна.` : ""}{" "}
            <button className="link" onClick={() => load()}>Дахин оролдох</button>
          </p>
        )}
        {mode === "live" && ready && stale && !err && <p className="notice">Хадгалсан өгөгдлийг харуулж байна. Сервертэй холбогдож байна.</p>}
        {ready && fixFor && (
          <section className="ai-down" role="alert">
            <div className="ai-down-main">
              <h2 className="ai-down-h">{failures.length} alert-ыг AI шинжилж чадаагүй</h2>
              <ul className="ai-down-causes">
                {causes.map(({ f, n }) => (
                  <li key={f.kind + f.code}>{n} alert: {failureWhy(f)}{f.code ? ` (${f.provider}, ${f.code} алдаа)` : ""}.</li>
                ))}
              </ul>
              <p className="ai-down-fix">{failureFix(fixFor)}</p>
            </div>
            {mode === "live" && (
              <button className="btn ghost" onClick={retriageFailed} disabled={!!bulk}>
                {bulk ? `Шинжилж байна ${bulk.done} / ${bulk.total}` : `${failures.length} alert-ыг дахин шинжлүүлэх`}
              </button>
            )}
          </section>
        )}

        {!ready ? (
          phase === "error" ? (
            <section className="state">
              <h1 className="state-h">Сервертэй холбогдож чадсангүй</h1>
              <p>{err}</p>
              <p className="dim">Backend ажиллаж байгаа эсэх, мөн энэ хуудасны хаяг backend-ийн CORS_ORIGINS-д орсон эсэхийг шалгана уу.</p>
              <div className="state-acts">
                <button className="btn solid" onClick={() => load()}>Дахин оролдох</button>
                <a className="btn ghost" href="/console/?demo=1">Жишээ өгөгдлөөр үзэх</a>
              </div>
            </section>
          ) : phase === "waking" ? (
            <section className="state">
              <h1 className="state-h">Сервер сэрж байна</h1>
              <p>Үнэгүй сервер 15 минут ашиглагдаагүй бол унтдаг. Эхний ачаалал 1 минут хүртэл үргэлжилнэ.</p>
              <div className="wake" aria-hidden><i style={{ width: `${Math.min(100, (waitSec / 60) * 100)}%` }} /></div>
              <p className="dim">{waitSec} секунд</p>
              <div className="state-acts"><a className="btn ghost" href="/console/?demo=1">Хүлээхгүйгээр жишээ өгөгдлөөр үзэх</a></div>
            </section>
          ) : (
            <section className="state" aria-busy="true">
              <div className="sk-wall">{Array.from({ length: 24 }, (_, i) => <span key={i} style={{ "--i": i } as React.CSSProperties} />)}</div>
            </section>
          )
        ) : tab === "alerts" ? (
          <>
            <section className="head">
              <h1 className="head-h">{rows.length ? headline : "Одоогоор alert ирээгүй байна"}</h1>
              {rows.length > 0 && (
                <p className="head-sub">
                  {loadingVerdicts > 0 ? <>Дүгнэлт ачаалж байна: {rows.length - loadingVerdicts} / {rows.length}.</> : fp + tp > 0 && (
                    <>Сүүлийн {rows.length} alert-аас {fp} нь хуурамч дохио тул агент хаасан, {tp} нь жинхэнэ халдлага.</>
                  )}
                  {failures.length > 0 && <> {failures.length} alert-ыг AI шинжилж чадаагүй.</>}
                  {pending > 0 && <> <button className="link" onClick={() => goTab("actions")}>{pending} арга хэмжээ зөвшөөрөл хүлээж байна.</button></>}
                </p>
              )}
            </section>

            {rows.length > 0 && (
              <section className="wall-wrap" aria-label="Alert-уудын хана, хуучнаас шинэ рүү">
                <Wall rows={byTime} matches={matches} selId={selId} newIds={newIds} loadingIds={loadingIds} onOpen={open} />
                <ul className="legend">
                  <li><i className="sw v-true_positive" />Жинхэнэ халдлага</li>
                  <li><i className="sw v-needs_human" />Хүн шалгах</li>
                  {failures.length > 0 && <li><i className="sw v-failed" />AI ажиллаагүй</li>}
                  <li><i className="sw v-false_positive" />Хуурамч дохио</li>
                  <li><i className="sw v-none" />Шинжлээгүй</li>
                </ul>
              </section>
            )}

            <section className="queue">
              <div className="filters">
                <div className="seg" role="group" aria-label="Дүгнэлтээр шүүх">
                  {FILTERS.filter((k) => k !== "failed" || failures.length > 0).map((k) => (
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
                  <p>Энэ шүүлтүүрт тохирох alert алга.</p>
                  <button className="btn ghost" onClick={() => { setVer("all"); setSev("all"); setQ(""); }}>Шүүлтүүр арилгах</button>
                </div>
              ) : (
                <table className="tbl">
                  <thead><tr><th>Цаг</th><th>Alert</th><th>Түвшин</th><th className="hide-sm">ATT&amp;CK</th><th>AI дүгнэлт</th></tr></thead>
                  <tbody>
                    {filtered.map(({ a, d }, i) => {
                      const t = fmtTime(a.timestamp);
                      const v = dvOf(d);
                      const pend = currentActions(d).some((x) => x.status === "pending");
                      const waiting = !d && loadingIds.has(a.alert_id);
                      return (
                        <tr key={a.alert_id} data-row={i} tabIndex={0}
                          className={`r-${v} ${cursor === i ? "cursor" : ""} ${selId === a.alert_id ? "open" : ""} ${newIds.has(a.alert_id) ? "fresh" : ""}`}
                          onClick={() => { setCursor(i); open(a.alert_id); }}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(a.alert_id); } }}>
                          <td className="t">{t.t}<small>{ago(a.timestamp, now)}</small></td>
                          <td>
                            <span className="rule">{a.rule_name}</span>
                            <span className="who code">{a.user ? `${a.user}@` : ""}{a.host?.name}</span>
                          </td>
                          <td><Sev s={a.severity} /></td>
                          <td className="hide-sm code dim">{a.mitre_technique ?? "—"}</td>
                          <td>
                            {waiting ? <span className="sk w60" aria-label="Ачаалж байна" /> : <Verdict v={v} />}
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
          </>
        ) : tab === "actions" ? (
          <ActionsInbox rows={newestFirst} busy={busy} now={now} onOpen={open} onDecide={decide} />
        ) : (
          <Metrics rows={rows} pending={pending} demo={mode === "demo"} />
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
