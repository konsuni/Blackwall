"use client";
import { useEffect, useRef, useState } from "react";
import { VER_LABEL, type DV } from "../lib/format";

export const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="logo">
      <path d="M16 2.6 4.6 6.9v8.3c0 7.1 4.8 12.3 11.4 14.2 6.6-1.9 11.4-7.1 11.4-14.2V6.9L16 2.6Z" fill="currentColor" />
      <circle cx="16" cy="15.6" r="4.6" fill="none" stroke="var(--logo-eye, #fff)" strokeWidth="2.4" />
      <circle cx="16" cy="15.6" r="1.4" fill="var(--logo-eye, #fff)" />
    </svg>
  );
}

export function Brand({ href = "/" }: { href?: string }) {
  return <a className="brand" href={href}><Logo /><span>Blackwall</span></a>;
}

export function Pill({ v, children }: { v: DV; children?: React.ReactNode }) {
  return <span className={`pill v-${v}`}><i aria-hidden />{children ?? VER_LABEL[v]}</span>;
}

export const Icon = {
  laptop: (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="5" width="16" height="11" rx="1.6" /><path d="M2.5 19h19" />
    </svg>
  ),
  desktop: (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="12" rx="1.6" /><path d="M9 20h6M12 16v4" />
    </svg>
  ),
  server: (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="3.5" width="16" height="7" rx="1.6" /><rect x="4" y="13.5" width="16" height="7" rx="1.6" /><path d="M8 7h.01M8 17h.01" />
    </svg>
  ),
  globe: (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.6 3.5 5.4 3.5 8.5s-1.1 5.9-3.5 8.5c-2.4-2.6-3.5-5.4-3.5-8.5s1.1-5.9 3.5-8.5Z" />
    </svg>
  ),
  check: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.4 6.6 11.4 12.5 5" /></svg>
  ),
  lock: (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="3.5" y="7" width="9" height="6.5" rx="1.4" /><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" /></svg>
  ),
  close: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
  ),
  refresh: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" /></svg>
  ),
  search: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="7" cy="7" r="4.8" /><path d="M10.6 10.6 14 14" /></svg>
  ),
  arrow: (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
  ),
};

export function CountUp({ value, decimals = 0, suffix = "", duration = 900 }: { value: number | null; decimals?: number; suffix?: string; duration?: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (value === null) return;
    if (reducedMotion()) { setShown(value); from.current = value; return; }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      setShown(a + (value - a) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  if (value === null) return <>—</>;
  return <>{shown.toFixed(decimals)}{suffix}</>;
}

export function Confirm({ title, body, yes, no = "Болих", busy, onYes, onNo }: {
  title: string; body?: string; yes: string; no?: string; busy?: boolean; onYes: () => void; onNo: () => void;
}) {
  const yesRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    yesRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onNo(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNo]);
  return (
    <div className="modal-root">
      <div className="scrim" onClick={onNo} />
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-h">
        <h2 id="confirm-h" className="modal-h">{title}</h2>
        {body && <p className="modal-p">{body}</p>}
        <div className="modal-acts">
          <button className="btn ghost" onClick={onNo}>{no}</button>
          <button ref={yesRef} className="btn solid" onClick={onYes} disabled={busy}>{busy ? "Хийж байна…" : yes}</button>
        </div>
      </div>
    </div>
  );
}

export type Toast = { id: number; text: string; tone: "ok" | "warn" | "err" };

export function Toasts({ items, dismiss }: { items: Toast[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`} onAnimationEnd={(e) => { if (e.animationName === "toast-life") dismiss(t.id); }}>
          <span className="toast-i" aria-hidden>{t.tone === "ok" ? Icon.check : "!"}</span>
          <span>{t.text}</span>
          <button className="toast-x" onClick={() => dismiss(t.id)} aria-label="Хаах">{Icon.close}</button>
          <i className="toast-life" />
        </div>
      ))}
    </div>
  );
}
