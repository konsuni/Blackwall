"use client";
import { useEffect, useRef, useState } from "react";
import { SEV_LABEL, SEV_RANK, VER_LABEL, type DV } from "../lib/format";

export const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="logo">
      <g fill="currentColor">
        <rect x="2" y="5" width="13" height="6" rx="0.6" /><rect x="17" y="5" width="13" height="6" rx="0.6" />
        <rect x="2" y="13" width="5.5" height="6" rx="0.6" /><rect x="24.5" y="13" width="5.5" height="6" rx="0.6" />
        <rect x="2" y="21" width="13" height="6" rx="0.6" /><rect x="17" y="21" width="13" height="6" rx="0.6" />
      </g>
      <rect x="9.5" y="13" width="13" height="6" rx="0.6" className="logo-hot" />
    </svg>
  );
}

export function Brand({ href = "/" }: { href?: string }) {
  return <a className="brand" href={href}><Logo /><span>Blackwall</span></a>;
}

export function Sev({ s }: { s: string }) {
  return (
    <span className="sev" data-level={SEV_RANK[s] ?? 0}>
      <span className="ticks" aria-hidden><i /><i /><i /><i /></span>
      <span>{SEV_LABEL[s] ?? s}</span>
    </span>
  );
}

export function Verdict({ v }: { v: DV }) {
  return (
    <span className={`verdict v-${v}`}>
      <i className="chip" aria-hidden />
      {VER_LABEL[v]}
    </span>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function CountUp({ value, decimals = 0, suffix = "", duration = 800 }: { value: number | null; decimals?: number; suffix?: string; duration?: number }) {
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

export function Ring({ value, size = 72 }: { value: number; size?: number }) {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const [v, setV] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setV(value));
    return () => cancelAnimationFrame(id);
  }, [value]);
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${Math.round(value * 100)}% итгэлтэй`}>
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" />
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - v)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ring-txt">{Math.round(value * 100)}%</text>
    </svg>
  );
}

export function HoldButton({ onConfirm, children, tone = "solid", disabled, ms = 900 }: {
  onConfirm: () => void; children: React.ReactNode; tone?: "solid" | "ghost"; disabled?: boolean; ms?: number;
}) {
  const [holding, setHolding] = useState(false);
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const start = () => {
    if (disabled || done) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      setHolding(false); setDone(true); onConfirm();
      setTimeout(() => setDone(false), 600);
    }, ms);
  };
  const stop = () => { clearTimeout(timer.current); setHolding(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button type="button" className={`btn hold ${tone} ${holding ? "holding" : ""} ${done ? "done" : ""}`} disabled={disabled}
      style={{ "--hold": `${ms}ms` } as React.CSSProperties}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); start(); } }}
      onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") stop(); }}>
      <span className="hold-fill" aria-hidden />
      <span className="hold-label">{children}</span>
    </button>
  );
}

export type Toast = { id: number; text: string; tone: "ok" | "warn" | "err" };

export function Toasts({ items, dismiss }: { items: Toast[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`} onAnimationEnd={(e) => { if (e.animationName === "toast-life") dismiss(t.id); }}>
          <span>{t.text}</span>
          <button className="toast-x" onClick={() => dismiss(t.id)} aria-label="Хаах">×</button>
          <i className="toast-life" />
        </div>
      ))}
    </div>
  );
}
