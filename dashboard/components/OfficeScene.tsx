"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon, Logo, reducedMotion } from "./ui";

type Kind = "laptop" | "desktop" | "server";
type DevState = "ok" | "attack" | "warn" | "cut";
type LineState = "idle" | "hot" | "warm" | "cut";
type Msg = { id: number; kind: "event" | "ai" | "me" | "ok" | "typing"; tone?: "red" | "amber"; who?: string; text?: string };
type Pt = [number, number];

const DEVICES: { id: string; name: string; kind: Kind; area: string }[] = [
  { id: "acc", name: "Нягтлан", kind: "laptop", area: "a" },
  { id: "dir", name: "Захирал", kind: "laptop", area: "b" },
  { id: "pos", name: "Касс", kind: "desktop", area: "c" },
  { id: "hr", name: "Хүний нөөц", kind: "desktop", area: "g" },
  { id: "web", name: "Вэб сервер", kind: "server", area: "h" },
  { id: "wh", name: "Агуулах", kind: "desktop", area: "i" },
];
const STATUS = { watch: "Бүх компьютерийг хянаж байна", think: "Шалгаж байна…", ask: "Таны хариултыг хүлээж байна" };
const CANCEL = new Error("cancel");
const initDevs = () => Object.fromEntries(DEVICES.map((d) => [d.id, "ok"])) as Record<string, DevState>;
const initLines = () => Object.fromEntries([...DEVICES.map((d) => d.id), "atk"].map((k) => [k, k === "atk" ? "cut" : "idle"])) as Record<string, LineState>;

export default function OfficeScene() {
  const mapRef = useRef<HTMLDivElement>(null);
  const hubRef = useRef<HTMLDivElement>(null);
  const atkRef = useRef<HTMLDivElement>(null);
  const devRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [geo, setGeo] = useState<{ w: number; h: number; hub: Pt; at: Record<string, Pt> } | null>(null);

  const [devs, setDevs] = useState(initDevs);
  const [lines, setLines] = useState(initLines);
  const [attacker, setAttacker] = useState<"hidden" | "hot" | "blocked">("hidden");
  const [thinking, setThinking] = useState(false);
  const [status, setStatus] = useState<keyof typeof STATUS>("watch");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [asking, setAsking] = useState<{ yes: string; no: string } | null>(null);
  const [pressing, setPressing] = useState(false);
  const [calm, setCalm] = useState(false);

  const paused = useRef(true);
  const hover = useRef(false);
  const visible = useRef(false);
  const answer = useRef<((yes: boolean) => void) | null>(null);
  const nextId = useRef(0);

  useLayoutEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const measure = () => {
      const box = map.getBoundingClientRect();
      const c = (el: HTMLElement | null): Pt => {
        if (!el) return [0, 0];
        const r = el.getBoundingClientRect();
        return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2];
      };
      const at: Record<string, Pt> = Object.fromEntries(DEVICES.map((d) => [d.id, c(devRefs.current[d.id])]));
      at.atk = c(atkRef.current);
      setGeo({ w: box.width, h: box.height, hub: c(hubRef.current), at });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(map);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const rm = reducedMotion();
    setCalm(rm);
    const run = { dead: false };
    const sync = () => { paused.current = hover.current || !visible.current || document.visibilityState !== "visible"; };
    const io = new IntersectionObserver(([e]) => { visible.current = e.isIntersecting; sync(); }, { threshold: 0.35 });
    if (mapRef.current) io.observe(mapRef.current);
    document.addEventListener("visibilitychange", sync);
    const scene = mapRef.current?.closest(".scene") as HTMLElement | null;
    const enter = () => { hover.current = true; sync(); };
    const leave = () => { hover.current = false; sync(); };
    scene?.addEventListener("pointerenter", enter);
    scene?.addEventListener("pointerleave", leave);

    const sleep = (ms: number) => new Promise<void>((resolve, reject) => {
      let left = ms;
      const tick = () => {
        if (run.dead) return reject(CANCEL);
        if (!paused.current) left -= 100;
        if (left <= 0) resolve(); else setTimeout(tick, 100);
      };
      setTimeout(tick, 100);
    });
    const push = (m: Omit<Msg, "id">) => setMsgs((p) => [...p.filter((x) => x.kind !== "typing"), { ...m, id: ++nextId.current }].slice(-4));
    const ask = (yes: string, no: string, autoMs: number) => new Promise<boolean>((resolve, reject) => {
      let done = false;
      answer.current = (v) => { if (done) return; done = true; answer.current = null; setAsking(null); setPressing(false); resolve(v); };
      setAsking({ yes, no });
      if (rm) return;
      // Nobody clicked: play the owner pressing "yes" (a visible press, never a countdown,
      // so the scene never suggests Blackwall acts without permission).
      let left = autoMs;
      const tick = () => {
        if (done) return;
        if (run.dead) return reject(CANCEL);
        if (!paused.current) left -= 100;
        if (left > 0) return void setTimeout(tick, 100);
        setPressing(true);
        setTimeout(() => { if (!run.dead) answer.current?.(true); }, 420);
      };
      setTimeout(tick, 100);
    });
    const think = async (ms: number) => {
      setStatus("think"); setThinking(true);
      await sleep(500);
      setMsgs((p) => [...p, { id: ++nextId.current, kind: "typing" as const }].slice(-4));
      await sleep(ms);
      setThinking(false);
    };
    const dev = (id: string, s: DevState) => setDevs((p) => ({ ...p, [id]: s }));
    const line = (id: string, s: LineState) => setLines((p) => ({ ...p, [id]: s }));

    async function loop() {
      await new Promise<void>((r) => { const t = () => (run.dead ? null : visible.current ? r() : setTimeout(t, 200)); t(); });
      for (;;) {
        await sleep(1400);
        dev("acc", "attack"); line("acc", "hot");
        push({ kind: "event", tone: "red", who: "Нягтлан", text: "Үл мэдэх програм нууц үгнүүдийг хуулж авах гэж байна." });
        await think(1300);
        push({ kind: "ai", text: "Энэ бол жинхэнэ халдлага. Нягтлангийн компьютерийг сүлжээнээс салгах уу?" });
        setStatus("ask");
        if (await ask("Тийм, салга", "Үгүй", 7000)) {
          push({ kind: "me", text: "Тийм, салга" });
          line("acc", "cut"); dev("acc", "cut");
          await sleep(700);
          push({ kind: "ok", text: "Салгалаа. Халдлага өөр компьютерт тархахгүй." });
        } else {
          push({ kind: "me", text: "Үгүй" });
          await sleep(600);
          push({ kind: "ai", text: "За, юу ч хийсэнгүй. Хүсвэл дараа нь шийдэж болно." });
        }
        setStatus("watch");
        await sleep(3400);

        dev("pos", "warn"); line("pos", "warm");
        push({ kind: "event", tone: "amber", who: "Касс", text: "Хэн нэгэн нууц үгээ нэг удаа буруу орууллаа." });
        await think(1100);
        push({ kind: "ai", text: "Санаа зоволтгүй, энэ хуурамч дохио. Би өөрөө хаачихлаа." });
        dev("pos", "ok"); line("pos", "idle");
        setStatus("watch");
        await sleep(3400);

        setAttacker("hot"); line("atk", "hot"); dev("web", "attack");
        push({ kind: "event", tone: "red", who: "Вэб сервер", text: "Гаднаас хэн нэгэн нууц үгийг 480 удаа таах гэж оролдлоо." });
        await think(1300);
        push({ kind: "ai", text: "Энэ бол халдлага. Халдагчийн хаягийг хаах уу?" });
        setStatus("ask");
        if (await ask("Тийм, хаа", "Үгүй", 7000)) {
          push({ kind: "me", text: "Тийм, хаа" });
          line("atk", "cut"); setAttacker("blocked"); dev("web", "ok");
          await sleep(700);
          push({ kind: "ok", text: "Хаалаа. Тэр хаягаас дахиж орж чадахгүй." });
        } else {
          push({ kind: "me", text: "Үгүй" });
          await sleep(600);
          push({ kind: "ai", text: "За. Дахиад оролдвол танд дахин хэлнэ." });
        }
        setStatus("watch");
        await sleep(3800);

        setMsgs([]); setDevs(initDevs()); setLines(initLines()); setAttacker("hidden");
      }
    }
    loop().catch(() => { /* unmounted */ });
    return () => {
      run.dead = true;
      answer.current = null;
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
      scene?.removeEventListener("pointerenter", enter);
      scene?.removeEventListener("pointerleave", leave);
    };
  }, []);

  const reply = (yes: boolean) => answer.current?.(yes);
  const path = (from: Pt, to: Pt) => `M${from[0].toFixed(1)},${from[1].toFixed(1)} L${to[0].toFixed(1)},${to[1].toFixed(1)}`;

  return (
    <div className="scene">
      <div className="scene-map" ref={mapRef}>
        <span className="scene-tag">Жишээ</span>
        {geo && (
          <svg className="links" width={geo.w} height={geo.h} viewBox={`0 0 ${geo.w} ${geo.h}`} aria-hidden>
            {DEVICES.map((d, i) => {
              const s = lines[d.id];
              return (
                <g key={d.id} className={`wire ${s}`}>
                  <path d={path(geo.at[d.id], geo.hub)} />
                  {!calm && s !== "cut" && (
                    <circle r={s === "hot" ? 3.6 : 2.6} className="pkt">
                      <animateMotion dur={s === "hot" ? "0.9s" : "2.8s"} begin={`${i * 0.45}s`} repeatCount="indefinite" path={path(geo.at[d.id], geo.hub)} />
                    </circle>
                  )}
                </g>
              );
            })}
            {attacker !== "hidden" && (
              <g className={`wire ${lines.atk}`}>
                <path d={path(geo.at.atk, geo.at.web)} />
                {!calm && lines.atk === "hot" && (
                  <circle r={3.6} className="pkt">
                    <animateMotion dur="0.7s" repeatCount="indefinite" path={path(geo.at.atk, geo.at.web)} />
                  </circle>
                )}
              </g>
            )}
          </svg>
        )}
        <div className="scene-grid">
          {DEVICES.map((d) => (
            <div key={d.id} className={`dev ${devs[d.id]}`} style={{ gridArea: d.area }} ref={(el) => { devRefs.current[d.id] = el; }}>
              <span className="dev-ico">{Icon[d.kind]}</span>
              <span className="dev-name">{d.name}</span>
              <span className="dev-st">
                {devs[d.id] === "cut" ? <>{Icon.lock} Салгасан</> : devs[d.id] === "attack" ? "Халдлага" : devs[d.id] === "warn" ? "Шалгаж байна" : "Хэвийн"}
              </span>
            </div>
          ))}
          <div className={`hub ${thinking ? "thinking" : ""}`} style={{ gridArea: "e" }} ref={hubRef}>
            <Logo size={34} />
          </div>
          <div className={`dev attacker ${attacker}`} style={{ gridArea: "f" }} ref={atkRef} aria-hidden={attacker === "hidden"}>
            <span className="dev-ico">{Icon.globe}</span>
            <span className="dev-name">Гадны хаяг</span>
            <span className="dev-st">{attacker === "blocked" ? <>{Icon.lock} Хаасан</> : "Халдагч"}</span>
          </div>
        </div>
      </div>

      <div className="scene-chat">
        <div className="chat-head">
          <span className="chat-av"><Logo size={18} /></span>
          <span>
            <b>Blackwall</b>
            <small className={`chat-st ${status}`}>{STATUS[status]}</small>
          </span>
        </div>
        <div className="chat-body" aria-live="polite">
          {msgs.length === 0 && <p className="chat-idle">Бүх компьютер хэвийн байна.</p>}
          {msgs.map((m) =>
            m.kind === "typing" ? (
              <div key={m.id} className="msg typing" aria-label="Бичиж байна"><i /><i /><i /></div>
            ) : m.kind === "event" ? (
              <div key={m.id} className={`msg event ${m.tone}`}><b>{m.who}</b><span>{m.text}</span></div>
            ) : m.kind === "ok" ? (
              <div key={m.id} className="msg ok">{Icon.check}<span>{m.text}</span></div>
            ) : (
              <div key={m.id} className={`msg ${m.kind}`}>{m.text}</div>
            ),
          )}
        </div>
        <div className={`chat-acts ${asking ? "on" : ""}`}>
          {asking && (
            <>
              <button className={`btn solid sm ${pressing ? "pressing" : ""}`} onClick={() => reply(true)}>{asking.yes}</button>
              <button className="btn ghost sm" onClick={() => reply(false)}>{asking.no}</button>
              <span className="chat-hint">Товчийг дараад үзээрэй</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
