"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Alert, Detail } from "../lib/types";
import { SEV_LABEL, VER_LABEL, VER_SHORT, ago, dvOf, fmtTime } from "../lib/format";
import { Sev, Verdict, reducedMotion } from "./ui";

export type Row = { a: Alert; d?: Detail };

type Slot = { kind: "half" } | { kind: "brick"; row?: Row; i: number };

// Running bond: even courses hold n whole bricks, odd courses start and end with a half brick.
function lay(rows: Row[], n: number, minCourses: number): Slot[][] {
  const courses: Slot[][] = [];
  let k = 0;
  for (let c = 0; k < rows.length || c < minCourses; c++) {
    const odd = c % 2 === 1;
    const whole = odd ? n - 1 : n;
    const course: Slot[] = odd ? [{ kind: "half" }] : [];
    for (let j = 0; j < whole; j++, k++) course.push({ kind: "brick", row: rows[k], i: k });
    if (odd) course.push({ kind: "half" });
    courses.push(course);
  }
  return courses;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function HeroWall({ rows, hrefFor, onProgress }: {
  rows: Row[];
  hrefFor: (id: string) => string;
  onProgress?: (resolved: number) => void;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [resolved, setResolved] = useState(0);
  const n = w >= 1080 ? 5 : w >= 760 ? 4 : w >= 520 ? 3 : 2;

  useEffect(() => {
    if (!w || !rows.length) return;
    if (reducedMotion()) { setResolved(rows.length); return; }
    let i = 0;
    let t: ReturnType<typeof setTimeout>;
    const step = () => { i += 1; setResolved(i); if (i < rows.length) t = setTimeout(step, 170); };
    t = setTimeout(step, 900);
    return () => clearTimeout(t);
  }, [rows.length, w > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { onProgress?.(resolved); }, [resolved, onProgress]);

  const courses = w ? lay(rows, n, 0) : [];
  return (
    <div ref={ref} className="hero-wall" style={{ "--n": n } as React.CSSProperties} aria-label="Alert-уудын хана">
      {courses.map((course, c) => (
        <div className="course" key={c}>
          {course.map((s, j) => {
            if (s.kind === "half" || !s.row) return <span key={j} className={`hb ${s.kind === "half" ? "half" : "blank"}`} aria-hidden />;
            const { a, d } = s.row;
            const done = s.i < resolved;
            const v = done ? dvOf(d) : "none";
            return (
              <a key={a.alert_id} href={hrefFor(a.alert_id)}
                className={`hb brick v-${v} ${s.i === resolved ? "scan" : ""}`}
                style={{ "--i": s.i } as React.CSSProperties}
                aria-label={`${a.rule_name}, ${a.host?.name}, ${done ? VER_LABEL[v] : "шинжилж байна"}`}>
                <span className="hb-rule">{a.rule_name}</span>
                <span className="hb-meta">
                  <span className="hb-host">{a.user ? `${a.user}@` : ""}{a.host?.name}</span>
                  <span className="hb-v">{done ? VER_SHORT[v] : "Шинжилж байна"}</span>
                </span>
              </a>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function Wall({ rows, matches, selId, newIds, loadingIds, onOpen }: {
  rows: Row[];
  matches: (r: Row) => boolean;
  selId: string | null;
  newIds: Set<string>;
  loadingIds: Set<string>;
  onOpen: (id: string) => void;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ r: Row; x: number; y: number } | null>(null);
  const n = Math.max(6, Math.min(Math.floor(w / 72), Math.ceil((rows.length + 1) / 3) + 1));
  const courses = w ? lay(rows, n, 3) : [];

  const show = (r: Row, el: HTMLElement) => {
    const box = ref.current!.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    setTip({ r, x: Math.min(Math.max(b.left - box.left + b.width / 2, 140), box.width - 140), y: b.top - box.top });
  };

  return (
    <div ref={ref} className="wall" style={{ "--n": n } as React.CSSProperties} onMouseLeave={() => setTip(null)}>
      {courses.map((course, c) => (
        <div className="course" key={c}>
          {course.map((s, j) => {
            if (s.kind === "half" || !s.row) return <span key={j} className={`wb ${s.kind === "half" ? "half" : "blank"}`} aria-hidden />;
            const r = s.row;
            const v = dvOf(r.d);
            const loading = !r.d && loadingIds.has(r.a.alert_id);
            return (
              <button key={r.a.alert_id} type="button"
                className={`wb brick v-${v} ${loading ? "loading" : ""} ${matches(r) ? "" : "faded"} ${selId === r.a.alert_id ? "current" : ""} ${newIds.has(r.a.alert_id) ? "fresh" : ""}`}
                style={{ "--i": s.i } as React.CSSProperties}
                aria-label={`${fmtTime(r.a.timestamp).t} ${r.a.rule_name}, ${SEV_LABEL[r.a.severity] ?? r.a.severity}, ${VER_LABEL[v]}`}
                onMouseEnter={(e) => show(r, e.currentTarget)} onFocus={(e) => show(r, e.currentTarget)} onBlur={() => setTip(null)}
                onClick={() => onOpen(r.a.alert_id)} />
            );
          })}
        </div>
      ))}
      {tip && (
        <div className="tip" style={{ left: tip.x, top: tip.y }} key={tip.r.a.alert_id} role="tooltip">
          <div className="tip-top"><span>{fmtTime(tip.r.a.timestamp).t}</span><span className="dim">{ago(tip.r.a.timestamp)}</span></div>
          <div className="tip-rule">{tip.r.a.rule_name}</div>
          <div className="tip-who code">{tip.r.a.user ? `${tip.r.a.user}@` : ""}{tip.r.a.host?.name}</div>
          <div className="tip-meta"><Sev s={tip.r.a.severity} /><Verdict v={dvOf(tip.r.d)} /></div>
        </div>
      )}
    </div>
  );
}
