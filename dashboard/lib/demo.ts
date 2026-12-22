import raw from "../data/demo.json";
import type { Alert, Detail } from "./types";

// Sample data: the 13 development test alerts (agent/eval/cases.json) with illustrative verdicts,
// plus one alert whose verdict is a real Gemini run (verdict id 42). Each sample verdict carries
// sample: true, and the UI labels it.
const base = raw as unknown as Detail[];

export const REAL_ID = "11111111-2222-3333-4444-555555555555";

// Shift timestamps so the newest alert arrived a few minutes ago, keeping the gaps between them.
export function demoDetails(now = Date.now()): Detail[] {
  const newest = Math.max(...base.map((d) => new Date(d.alert.timestamp).getTime()));
  const shift = now - 3 * 60_000 - newest;
  return base.map((d) => ({
    ...d,
    alert: { ...d.alert, timestamp: new Date(new Date(d.alert.timestamp).getTime() + shift).toISOString() } as Alert,
    actions: d.actions.map((a) => ({ ...a })),
  }));
}

export const demoById = (id: string) => base.find((d) => d.alert.alert_id === id);
