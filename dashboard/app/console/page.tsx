"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import type { ActionT, Row } from "../../lib/types";
import { useFeed, errMsg, type Mode } from "../../lib/useFeed";
import { VER_LABEL, aiFailure, ago, currentActions, dvOf, failureFix, failureWhy, initials, vOf, type Failure } from "../../lib/format";
import { actPlain } from "../../lib/plain";
import AlertDrawer from "../../components/AlertDrawer";
import DecisionCard from "../../components/DecisionCard";
import History, { EventList } from "../../components/History";
import Results from "../../components/Results";
import { Brand, Confirm, CountUp, Icon, Toasts, type Toast } from "../../components/ui";

type Tab = "home" | "history" | "results";
const TABS: [Tab, string][] = [["home", "Хяналт"], ["history", "Түүх"], ["results", "Үр дүн"]];

function causesOf(failures: Failure[]) {
  const by = new Map<string, { f: Failure; n: number }>();
  failures.forEach((f) => {
    const k = f.kind === "stub" ? "stub" : `${f.provider}:${f.code}`;
    const c = by.get(k);
    if (c) c.n += 1; else by.set(k, { f, n: 1 });
  });
  return [...by.values()].sort((a, b) => b.n - a.n);
}

const isDecision = (r: Row) => {
  const v = dvOf(r.d);
  return v === "needs_human" || (v === "true_positive" && currentActions(r.d).some((x) => x.status === "pending"));
};

export default function Console() {
  const [mode, setMode] = useState<Mode | null>(null);
  const { alerts, details, phase, err, updatedAt, stale, waitSec, loadingIds, refreshing, load, put } = useFeed(mode);

  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<Tab>("home");
  const [selId, setSelId] = useState<string | null>(null);
  const [analyst, setAnalyst] = useState("analyst");
  const [busy, setBusy] = useState("");
  const [fbSent, setFbSent] = useState<Record<string, string>>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const [asking, setAsking] = useState<ActionT | null>(null);
  const [allCards, setAllCards] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const wanted = useRef<string | null>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setMode(p.has("demo") ? "demo" : "live");
    wanted.current = p.get("alert");
    const t = p.get("tab");
    if (t === "history" || t === "results") setTab(t);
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
    if (fresh.length) toast(fresh.length === 1 ? "Шинэ үйл явдал ирлээ" : `${fresh.length} шинэ үйл явдал ирлээ`, "warn");
  }, [alerts, phase, toast]);

  useEffect(() => {
    if (phase === "ready" && wanted.current && alerts.some((a) => a.alert_id === wanted.current)) {
      setSelId(wanted.current);
      wanted.current = null;
    }
  }, [phase, alerts]);

  const rows: Row[] = useMemo(() => alerts.map((a) => ({ a, d: details[a.alert_id] })), [alerts, details]);
  const newestFirst = useMemo(() => [...rows].sort((x, y) => (x.a.timestamp < y.a.timestamp ? 1 : -1)), [rows]);
  const decisions = useMemo(() => newestFirst.filter(isDecision), [newestFirst]);
  const failures = useMemo(() => rows.map((r) => aiFailure(r.d)).filter((f): f is Failure => !!f), [rows]);
  const causes = useMemo(() => causesOf(failures), [failures]);
  const count = (v: string) => rows.filter((r) => dvOf(r.d) === v).length;
  const tp = count("true_positive"), fp = count("false_positive");
  // "0 attacks" would be a claim; only show counts once the AI has judged something.
  const judged = tp + fp + count("needs_human");
  const loadingAll = rows.length > 0 && rows.every((r) => !r.d) && loadingIds.size > 0;

  const selAlert = selId ? alerts.find((a) => a.alert_id === selId) : undefined;

  const open = useCallback((id: string) => {
    setSelId(id);
    if (mode === "live") api.getAlert(id).then(put).catch(() => { /* keep what we have */ });
  }, [mode, put]);

  async function decide(a: ActionT, kind: "approve" | "reject") {
    const d = details[a.alert_id];
    if (mode === "demo" && d) {
      put({ ...d, actions: d.actions.map((x) => x.id === a.id ? {
        ...x, status: kind === "approve" ? "executed" : "rejected", decided_by: who(), decided_at: new Date().toISOString(),
        result: kind === "approve" ? "Туршилтын горим: бодитоор хийгдээгүй" : null,
      } : x) });
      return;
    }
    await (kind === "approve" ? api.approve : api.reject)(a.id, who());
  }

  async function approve(a: ActionT) {
    setBusy(`act${a.id}`);
    try {
      await decide(a, "approve");
      if (mode === "live") put(await api.getAlert(a.alert_id));
      toast(`${actPlain(a.type).done}: ${a.target}`);
      setAsking(null);
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusy(""); }
  }

  async function rejectAll(alertId: string) {
    const pend = currentActions(details[alertId]).filter((x) => x.status === "pending");
    if (!pend.length) return;
    setBusy(`rej${alertId}`);
    try {
      for (const a of pend) await decide(a, "reject");
      if (mode === "live") put(await api.getAlert(alertId));
      else {
        const d = details[alertId];
        if (d) put({ ...d, actions: d.actions.map((x) => pend.some((p) => p.id === x.id)
          ? { ...x, status: "rejected" as const, decided_by: who(), decided_at: new Date().toISOString() } : x) });
      }
      toast("Татгалзлаа. Юу ч хийгдээгүй.", "warn");
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusy(""); }
  }

  async function sendFeedback(id: string, correct: boolean, note: string) {
    setBusy("fb");
    try {
      if (mode === "live") await api.feedback(id, correct, who(), note.trim());
      setFbSent((p) => ({ ...p, [id]: correct ? "Баярлалаа. Зөв гэж тэмдэглэлээ." : "Баярлалаа. AI-г сайжруулахад ашиглана." }));
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusy(""); }
  }

  async function runTriage(id: string) {
    setBusy("triage");
    try {
      await api.triage(id);
      const d = await api.getAlert(id);
      put(d);
      const f = aiFailure(d);
      toast(f ? `AI шалгаж чадсангүй: ${failureWhy(f)}` : `Шалгаж дууслаа: ${VER_LABEL[vOf(d)]}`, f ? "err" : vOf(d) === "true_positive" ? "warn" : "ok");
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
      toast(ok === ids.length ? `${ok} үйл явдлыг амжилттай шалгалаа` : `${ids.length}-аас ${ok}-г шалгалаа, бусад нь дахин алдаа өгсөн`, ok === ids.length ? "ok" : "err");
    } catch (e) { toast(errMsg(e), "err"); } finally { setBulk(null); }
  }

  const goTab = (t: Tab) => { setTab(t); setSelId(null); window.scrollTo({ top: 0 }); };
  const ready = phase === "ready";
  const fixFor = causes.find((c) => c.f.kind === "error")?.f ?? causes[0]?.f;
  const cards = allCards ? decisions : decisions.slice(0, 3);

  let head: React.ReactNode, sub: string;
  if (!rows.length) { head = "Одоогоор үйл явдал алга"; sub = "Шинэ аюул гарвал энд шууд гарч ирнэ."; }
  else if (loadingAll) { head = "Үйл явдлуудыг уншиж байна…"; sub = `${rows.length} үйл явдлын AI дүгнэлтийг ачаалж байна.`; }
  else if (decisions.length) { head = <><CountUp value={decisions.length} /> зүйл таны шийдвэрийг хүлээж байна</>; sub = fp ? `AI ${fp} хуурамч дохиог өөрөө хаасан.` : "Бусдыг нь AI шалгаж дууссан."; }
  else if (failures.length) { head = "AI түр ажиллахгүй байна"; sub = `${failures.length} үйл явдлыг шалгаж чадсангүй. Доорх зааврыг харна уу.`; }
  else { head = "Бүх зүйл хэвийн байна"; sub = fp ? `AI ${fp} хуурамч дохиог өөрөө хаасан. Шинэ аюул гарвал энд шууд гарч ирнэ.` : "Шинэ аюул гарвал энд шууд гарч ирнэ."; }

  const statusText = mode === "demo" ? "Жишээ өгөгдөл" : err && ready ? "Холболт тасарсан" : ready && !stale ? "Холбогдсон" : phase === "waking" ? "Сервер асаж байна" : "Холбогдож байна";
  const statusTone = mode === "demo" ? "demo" : err ? "down" : ready && !stale ? "live" : "wait";

  return (
    <div className="console">
      <header className="topbar">
        <div className="topbar-in">
          <Brand />
          <nav className="tabs" aria-label="Консол">
            {TABS.map(([k, label]) => (
              <button key={k} className={`tab ${tab === k ? "on" : ""}`} aria-current={tab === k ? "page" : undefined} onClick={() => goTab(k)}>
                {label}
                {k === "home" && decisions.length > 0 && <span className="badge">{decisions.length}</span>}
              </button>
            ))}
          </nav>
          <div className="topbar-right">
            <span className={`status ${statusTone}`} role="status">
              <span className="dot" aria-hidden />
              <span>{statusText}</span>
              {mode === "live" && ready && updatedAt && <span className="dim hide-sm">{ago(new Date(updatedAt).toISOString(), now)}</span>}
            </span>
            {mode === "live" && (
              <button className={`icon-btn ${refreshing ? "spinning" : ""}`} onClick={() => load()} disabled={refreshing} aria-label="Шинэчлэх" title="Шинэчлэх">
                {Icon.refresh}
              </button>
            )}
            <label className="who-chip hide-sm" title="Шийдвэр гаргаж буй хүний нэр">
              <span className="avatar">{initials(analyst)}</span>
              <input className="who-input" value={analyst} onChange={(e) => changeAnalyst(e.target.value)} aria-label="Таны нэр" />
            </label>
          </div>
        </div>
      </header>

      <main className="shell">
        {mode === "demo" && (
          <p className="notice">Жишээ өгөгдөл. Таны дарсан товч зөвхөн энэ хуудсанд хадгалагдана. <a href="/console/">Шууд өгөгдөл үзэх</a></p>
        )}
        {mode === "live" && ready && err && (
          <p className="notice err" role="alert">
            {err} {stale && updatedAt ? `Сүүлд ${ago(new Date(updatedAt).toISOString(), now)} хадгалсан өгөгдлийг харуулж байна.` : ""}{" "}
            <button className="link" onClick={() => load()}>Дахин оролдох</button>
          </p>
        )}

        {!ready ? (
          phase === "error" ? (
            <section className="state">
              <h1 className="c-h">Сервертэй холбогдож чадсангүй</h1>
              <p className="c-sub">{err}</p>
              <div className="state-acts">
                <button className="btn solid" onClick={() => load()}>Дахин оролдох</button>
                <a className="btn ghost" href="/console/?demo=1">Жишээ өгөгдөл үзэх</a>
              </div>
            </section>
          ) : phase === "waking" ? (
            <section className="state">
              <h1 className="c-h">Сервер асаж байна</h1>
              <p className="c-sub">Үнэгүй сервер 15 минут ашиглагдаагүй бол унтдаг. Асахад 1 минут хүртэл болно.</p>
              <div className="wake" aria-hidden><i style={{ width: `${Math.min(100, (waitSec / 60) * 100)}%` }} /></div>
              <p className="dim">{waitSec} секунд</p>
              <div className="state-acts"><a className="btn ghost" href="/console/?demo=1">Хүлээхгүйгээр жишээ үзэх</a></div>
            </section>
          ) : (
            <section className="state" aria-busy="true">
              <span className="sk w60 tall" /><span className="sk w40" />
              <div className="sk-cards"><span /><span /><span /></div>
            </section>
          )
        ) : tab === "home" ? (
          <>
            <section className="c-head">
              <h1 className="c-h">{head}</h1>
              <p className="c-sub">{sub}</p>
            </section>

            {fixFor && (
              <section className="aidown" role="alert">
                <div className="aidown-main">
                  <h2 className="aidown-h">AI {failures.length} үйл явдлыг шалгаж чадсангүй</h2>
                  <ul>{causes.map(({ f, n }) => <li key={f.kind + f.code}>{failureWhy(f)}{causes.length > 1 ? ` (${n})` : ""}</li>)}</ul>
                  <p className="aidown-fix">Засах арга: {failureFix(fixFor)}</p>
                </div>
                {mode === "live" && (
                  <button className="btn solid" onClick={retriageFailed} disabled={!!bulk}>
                    {bulk ? `Шалгаж байна ${bulk.done}/${bulk.total}` : `Дахин шалгуулах (${failures.length})`}
                  </button>
                )}
              </section>
            )}

            {judged > 0 && (
              <dl className="tiles">
                <div className="tile"><dt>Нийт үйл явдал</dt><dd className="tile-v"><CountUp value={rows.length} /></dd></div>
                <div className="tile t-red"><dt>Халдлага</dt><dd className="tile-v"><CountUp value={tp} /></dd></div>
                <div className="tile t-green"><dt>AI өөрөө хаасан</dt><dd className="tile-v"><CountUp value={fp} /></dd></div>
                <div className="tile t-amber"><dt>Таны шийдвэр</dt><dd className="tile-v"><CountUp value={decisions.length} /></dd></div>
              </dl>
            )}

            {decisions.length > 0 && (
              <section className="c-sec">
                <h2 className="c-h2">Таны шийдвэр хэрэгтэй</h2>
                <div className="cards">
                  {cards.map((r, i) => (
                    <DecisionCard key={r.a.alert_id} r={r} now={now} busy={busy} index={i}
                      onAsk={setAsking} onRejectAll={() => rejectAll(r.a.alert_id)} onOpen={() => open(r.a.alert_id)} />
                  ))}
                </div>
                {decisions.length > 3 && (
                  <button className="btn ghost more-btn" onClick={() => setAllCards((v) => !v)}>
                    {allCards ? "Цөөнийг харуулах" : `Бүгдийг харах (${decisions.length})`}
                  </button>
                )}
              </section>
            )}

            {rows.length > 0 && (
              <section className="c-sec">
                <div className="c-sec-head">
                  <h2 className="c-h2">Сүүлд болсон</h2>
                  <button className="link" onClick={() => goTab("history")}>Бүх түүх {Icon.arrow}</button>
                </div>
                <EventList rows={newestFirst.slice(0, 6)} now={now} loadingIds={loadingIds} onOpen={open} />
              </section>
            )}
          </>
        ) : tab === "history" ? (
          <History rows={newestFirst} now={now} loadingIds={loadingIds} onOpen={open} />
        ) : (
          <Results rows={rows} demo={mode === "demo"} />
        )}
      </main>

      {selId && selAlert && (
        <AlertDrawer
          alert={selAlert}
          detail={details[selId]}
          live={mode === "live"}
          busy={busy}
          feedbackSent={fbSent[selId]}
          onClose={() => setSelId(null)}
          onTriage={() => runTriage(selId)}
          onAsk={setAsking}
          onRejectAll={() => rejectAll(selId)}
          onFeedback={(c, n) => sendFeedback(selId, c, n)}
        />
      )}

      {asking && (
        <Confirm
          title={actPlain(asking.type).ask(asking.target)}
          body={`${actPlain(asking.type).explain(asking.target)}${mode === "demo" ? " Энэ бол жишээ тул бодитоор юу ч хийгдэхгүй." : ""}`}
          yes={`Тийм, ${actPlain(asking.type).verb.toLowerCase()}`}
          busy={busy === `act${asking.id}`}
          onYes={() => approve(asking)}
          onNo={() => setAsking(null)}
        />
      )}

      <Toasts items={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </div>
  );
}
