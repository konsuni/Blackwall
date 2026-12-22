"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "./api";
import { demoDetails } from "./demo";
import type { Alert, Detail } from "./types";

export type Mode = "live" | "demo";
export type Phase = "connecting" | "waking" | "ready" | "error";

const CACHE = "bw-cache-v1";
type Cache = { at: number; alerts: Alert[]; details: Record<string, Detail> };

export const errMsg = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  if (/Failed to fetch|aborted|NetworkError|Load failed/i.test(m))
    return `${api.API_BASE} сервертэй холбогдож чадсангүй.`;
  return m;
};

async function pool<T>(items: T[], size: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  const worker = async () => { while (i < items.length) await fn(items[i++]); };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

export function useFeed(mode: Mode | null) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const ref = useRef<Record<string, Detail>>({});
  const [phase, setPhase] = useState<Phase>("connecting");
  const [err, setErr] = useState("");
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [stale, setStale] = useState(false);
  const [waitSec, setWaitSec] = useState(0);
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);

  const put = useCallback((d: Detail) => {
    ref.current = { ...ref.current, [d.alert.alert_id]: d };
    setDetails(ref.current);
    setAlerts((prev) => prev.map((a) => (a.alert_id === d.alert.alert_id ? d.alert : a)));
  }, []);

  const load = useCallback(async (silent = false) => {
    if (mode !== "live") return;
    setRefreshing(true);
    const started = Date.now();
    const tick = silent ? null : setInterval(() => {
      const s = Math.round((Date.now() - started) / 1000);
      setWaitSec(s);
      if (s >= 4) setPhase((p) => (p === "connecting" ? "waking" : p));
    }, 1000);
    try {
      const list = await api.listAlerts(50);
      const need = list
        .filter((a) => { const d = ref.current[a.alert_id]; return !d || d.alert.status !== a.status; })
        .map((a) => a.alert_id);
      setAlerts(list.map((a) => ref.current[a.alert_id]?.alert.status === a.status ? ref.current[a.alert_id].alert : a));
      setPhase("ready");
      setErr("");
      setStale(false);
      setUpdatedAt(Date.now());
      setLoadingIds(new Set(need));
      await pool(need, 8, async (id) => {
        try { put(await api.getAlert(id)); } catch { /* the row keeps its last known state */ }
        finally { setLoadingIds((s) => { const n = new Set(s); n.delete(id); return n; }); }
      });
    } catch (e) {
      setErr(errMsg(e));
      setPhase((p) => (p === "ready" ? "ready" : "error"));
    } finally {
      if (tick) clearInterval(tick);
      setWaitSec(0);
      setRefreshing(false);
    }
  }, [mode, put]);

  useEffect(() => {
    if (mode === null) return;
    if (mode === "demo") {
      const md = demoDetails();
      const map = Object.fromEntries(md.map((d) => [d.alert.alert_id, d]));
      ref.current = map;
      setDetails(map);
      setAlerts(md.map((d) => d.alert));
      setPhase("ready");
      setUpdatedAt(Date.now());
      return;
    }
    try {
      const c = JSON.parse(localStorage.getItem(CACHE) || "null") as Cache | null;
      if (c?.alerts?.length) {
        ref.current = c.details || {};
        setDetails(ref.current);
        setAlerts(c.alerts);
        setPhase("ready");
        setStale(true);
        setUpdatedAt(c.at);
      }
    } catch { /* ignore a broken cache */ }
    load();
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (mode !== "live" || phase !== "ready" || stale) return;
    try { localStorage.setItem(CACHE, JSON.stringify({ at: updatedAt ?? Date.now(), alerts, details })); } catch { /* quota */ }
  }, [mode, phase, stale, alerts, details, updatedAt]);

  useEffect(() => {
    if (mode !== "live") return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && !refreshing) load(true);
    }, 20000);
    return () => clearInterval(t);
  }, [mode, load, refreshing]);

  return { alerts, details, phase, err, updatedAt, stale, waitSec, loadingIds, refreshing, load, put };
}
