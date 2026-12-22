"use client";
import { useEffect, useRef, useState } from "react";
import { REAL_ID, demoById } from "../../lib/demo";
import { ACT_TYPE, fmtNum, num, reasons, str } from "../../lib/format";
import { HoldButton, Ring, Sev } from "../ui";

const real = demoById(REAL_ID)!;
const A = real.alert;

const STEPS = [
  {
    h: "Alert ирнэ",
    p: "Wazuh-ийн дүрэм ажиллах бүрт alert Blackwall-д ирнэ: аль host дээр, ямар хэрэглэгч, ямар процесс, ямар команд ажилласан, MITRE ATT&CK-ийн аль техниктэй таарч байгааг агуулна.",
  },
  {
    h: "Агент шинжилнэ",
    p: "AI агент процессын гинжин хэлхээ, сүлжээний холболт, IP болон файлын нэр хүндийг шалгаад, яагаад тийм дүгнэлтэд хүрснээ алхам алхмаар бичнэ. Энэ бол агентын бодит гаралт.",
  },
  {
    h: "Та шийднэ",
    p: "Агент дүгнэлт, итгэлийн түвшин, хариу арга хэмжээ санал болгоно. Host тусгаарлах, IP хаах, процесс зогсоох гэсэн гурван үйлдлээс өөрийг хийж чадахгүй, тэр нь ч зөвхөн таны зөвшөөрлөөр хийгдэнэ.",
  },
  {
    h: "Агентыг хэмжинэ",
    p: "Шошготой тест alert болон таны «зөв, буруу» санал дээр агентын нарийвчлалыг хэмжинэ. Жинхэнэ халдлагыг алгасах нь хамгийн том эрсдэл тул recall-ийг тусад нь хардаг.",
  },
];

function AlertPreview() {
  return (
    <div className="pv">
      <div className="pv-top"><Sev s={A.severity} /><span className="dim">Wazuh дүрэм {A.rule_id}</span></div>
      <h4 className="pv-title">{A.rule_name}</h4>
      <dl className="kv">
        <dt>Хаана</dt><dd><span className="code">{A.user}@{A.host.name}</span> <span className="code dim">{A.host.ip}</span></dd>
        <dt>Процесс</dt><dd className="code">{A.process?.parent}<span className="arrow">›</span>{A.process?.name}</dd>
        <dt>ATT&amp;CK</dt><dd className="code">{A.mitre_technique}</dd>
      </dl>
      <pre className="term">{A.process?.cmdline}</pre>
    </div>
  );
}

function AgentPreview({ on }: { on: boolean }) {
  return (
    <div className="pv">
      <p className="pv-k">Агент юу шалгасан бэ</p>
      <ol className={`steps ${on ? "play" : ""}`}>
        {reasons(real).map((s, i) => <li key={i} style={{ "--i": i } as React.CSSProperties}>{s}</li>)}
      </ol>
      <dl className="judge-meta">
        <div><dt>Загвар</dt><dd>{str(real, "model")}</dd></div>
        <div><dt>Хэрэгсэл</dt><dd>{num(real, "tool_calls")}</dd></div>
        <div><dt>Токен</dt><dd>{fmtNum((num(real, "input_tokens") ?? 0) + (num(real, "output_tokens") ?? 0))}</dd></div>
        <div><dt>Хугацаа</dt><dd>{((num(real, "duration_ms") ?? 0) / 1000).toFixed(1)} сек</dd></div>
      </dl>
    </div>
  );
}

function DecidePreview() {
  const [state, setState] = useState<Record<number, "approved" | "rejected">>({});
  return (
    <div className="pv">
      <section className="judge v-true_positive">
        <div className="judge-main">
          <p className="judge-k">AI агентын дүгнэлт</p>
          <p className="judge-v">Жинхэнэ халдлага</p>
          <p className="summary">{str(real, "summary")}</p>
        </div>
        <Ring value={num(real, "confidence") ?? 0} />
      </section>
      {real.actions.map((a) => (
        <div key={a.id} className={`action s-${state[a.id] ?? "pending"}`}>
          <div className="what">
            <span className="what-t">{ACT_TYPE[a.type]}</span>
            <span className="code">{a.target}</span>
          </div>
          {state[a.id] ? (
            <p className={`done s-${state[a.id]}`}>
              <b>{state[a.id] === "approved" ? "Зөвшөөрсөн" : "Татгалзсан"}</b>
              <span className="dim res">Туршилтын горим: бодитоор хэрэгжээгүй.</span>
              <button className="link" onClick={() => setState((s) => { const n = { ...s }; delete n[a.id]; return n; })}>Буцаах</button>
            </p>
          ) : (
            <div className="decide">
              <HoldButton onConfirm={() => setState((s) => ({ ...s, [a.id]: "approved" }))}>Дарж байгаад зөвшөөрөх</HoldButton>
              <HoldButton tone="ghost" onConfirm={() => setState((s) => ({ ...s, [a.id]: "rejected" }))}>Татгалзах</HoldButton>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

const MEASURED: [string, number, string][] = [
  ["Recall", 100, "Жинхэнэ халдлагыг нэгийг ч алгасаагүй"],
  ["Precision", 100, "Халдлага гэсэн дүгнэлт бүр зөв байсан"],
  ["Зөв дүгнэлт", 95, "3 давталтад 39 дүгнэлтээс 37 нь зөв"],
  ["Шинжээчид шилжүүлсэн", 8, "Агент эргэлзээд шийдвэрийг хүнд үлдээсэн"],
];

function MeasurePreview({ on }: { on: boolean }) {
  return (
    <div className="pv">
      <dl className={`stats ${on ? "play" : ""}`}>
        {MEASURED.map(([k, v, why], i) => (
          <div key={k} className="stat" style={{ "--i": i } as React.CSSProperties}>
            <dt><span>{k}</span><small className="dim">{why}</small></dt>
            <dd className="stat-v">{v}%</dd>
            <dd className="stat-bar"><i style={{ width: on ? `${v}%` : 0 }} /></dd>
          </div>
        ))}
      </dl>
      <p className="pv-foot dim">
        Хөгжүүлэлтийн 13 зохиомол alert, gemini-3.5-flash-lite, 3 давталт. Дундаж хугацаа 16.5 сек.
        Буруу гарсан 2 нь Gemini-ийн 503 ачааллаас болсон fallback. Эцсийн үнэлгээг лабын 60–100 шошготой alert дээр хийнэ.
      </p>
    </div>
  );
}

const preview = (i: number, on: boolean) =>
  i === 0 ? <AlertPreview /> : i === 1 ? <AgentPreview on={on} /> : i === 2 ? <DecidePreview /> : <MeasurePreview on={on} />;

export default function Story() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i)); });
    }, { rootMargin: "-45% 0px -50% 0px" });
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <section className="story" id="how">
      <div className="frame">
        <header className="story-head">
          <h2 className="display-2">Нэг alert-ын зам</h2>
          <p className="lede">
            Доорх alert болон дүгнэлт нь Blackwall-ын бодит ажиллагаанаас авсан: 2026 оны 12-р сарын 9-нд Gemini агент энэ alert-ыг 2.9 секундэд шинжилсэн.
          </p>
        </header>
        <div className="story-grid">
          <ol className="story-steps">
            {STEPS.map((s, i) => (
              <li key={s.h} data-i={i} ref={(el) => { refs.current[i] = el; }} className={`story-step ${active === i ? "on" : ""}`}>
                <span className="step-n" aria-hidden>{i + 1}</span>
                <h3 className="step-h">{s.h}</h3>
                <p>{s.p}</p>
                <div className="inline-pv">{preview(i, true)}</div>
              </li>
            ))}
          </ol>
          <div className="stage" aria-hidden={false}>
            <div className="stage-in">
              <div className="stage-bar">
                <span>Алхам {active + 1} / {STEPS.length}</span>
                <span className="stage-bricks" aria-hidden>{STEPS.map((_, i) => <i key={i} className={i <= active ? "on" : ""} />)}</span>
              </div>
              <div className="stage-pv" key={active}>{preview(active, true)}</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
