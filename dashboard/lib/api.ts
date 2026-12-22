import type { ActionT, Alert, Detail } from "./types";

export const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "https://blackwall-backend.onrender.com"
).replace(/\/$/, "");

async function req<T>(path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(API_BASE + path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init.headers || {}) },
      signal: ctrl.signal,
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`${r.status} ${text}`.slice(0, 300));
    return (text ? JSON.parse(text) : {}) as T;
  } finally {
    clearTimeout(timer);
  }
}

// A free Render instance can take about a minute to wake up, so the first list call waits longer.
export const listAlerts = (limit = 50) => req<Alert[]>(`/alerts?limit=${limit}`, {}, 90000);
export const getAlert = (id: string) => req<Detail>(`/alerts/${encodeURIComponent(id)}`);
export const approve = (actionId: number, analyst: string) =>
  req<ActionT>(`/actions/${actionId}/approve`, { method: "POST", body: JSON.stringify({ analyst }) });
export const reject = (actionId: number, analyst: string) =>
  req<ActionT>(`/actions/${actionId}/reject`, { method: "POST", body: JSON.stringify({ analyst }) });
export const feedback = (alertId: string, correct: boolean, analyst: string, note?: string) =>
  req<unknown>(`/alerts/${encodeURIComponent(alertId)}/feedback`, {
    method: "POST",
    body: JSON.stringify({ correct, analyst, note: note || null }),
  });
// The agent can take 1-5 minutes.
export const triage = (alertId: string) =>
  req<unknown>(`/alerts/${encodeURIComponent(alertId)}/triage`, { method: "POST" }, 300000);
