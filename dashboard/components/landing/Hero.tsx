"use client";
import { useCallback, useMemo, useState } from "react";
import { demoDetails } from "../../lib/demo";
import { vOf } from "../../lib/format";
import { HeroWall, type Row } from "../AlertWall";

export default function Hero() {
  const rows: Row[] = useMemo(
    () => demoDetails().map((d) => ({ a: d.alert, d })).sort((x, y) => (x.a.timestamp < y.a.timestamp ? -1 : 1)),
    [],
  );
  const [done, setDone] = useState(0);
  const onProgress = useCallback((n: number) => setDone(n), []);
  const seen = rows.slice(0, done);
  const n = (v: string) => seen.filter((r) => vOf(r.d) === v).length;
  const finished = done >= rows.length;

  return (
    <section className="hero">
      <div className="frame">
        <h1 className="hero-h">
          <span className="line">Хуурамч дохиог AI шүүнэ.</span>
          <span className="line">Жинхэнэ халдлагыг та шийднэ.</span>
        </h1>
        <div className="hero-row">
          <p className="lede">
            Blackwall нь Wazuh-ийн alert бүрийг AI агентаар шинжилж, шалтгааныг нь бичээд, хариу арга хэмжээ санал болгоно.
            Таны зөвшөөрөлгүйгээр нэг ч үйлдэл хийгдэхгүй.
          </p>
          <div className="ctas">
            <a className="btn solid" href="/console/">Консол нээх</a>
            <a className="btn ghost" href="/console/?demo=1">Жишээгээр үзэх</a>
          </div>
        </div>
      </div>

      <div className="frame wide">
        <HeroWall rows={rows} hrefFor={(id) => `/console/?demo=1&alert=${encodeURIComponent(id)}`} onProgress={onProgress} />
        <div className="hero-foot">
          <p className="tally" aria-live="polite">
            {finished
              ? <>{rows.length} alert-аас {n("false_positive")} нь хуурамч дохио тул агент хаасан. {n("true_positive")} нь жинхэнэ халдлага, арга хэмжээний саналтай. {n("needs_human")} нь таны шийдвэрийг хүлээж байна.</>
              : <>Агент alert-уудыг шинжилж байна: {done} / {rows.length}</>}
          </p>
          <ul className="legend">
            <li><i className="sw v-true_positive" />Жинхэнэ халдлага</li>
            <li><i className="sw v-needs_human" />Хүн шалгах</li>
            <li><i className="sw v-false_positive" />Хуурамч дохио</li>
          </ul>
        </div>
        <p className="caption">Хөгжүүлэлтийн тестийн alert-ууд, жишээ дүгнэлттэй. Тоосго бүрийг дарж консолд нээнэ.</p>
      </div>
    </section>
  );
}
