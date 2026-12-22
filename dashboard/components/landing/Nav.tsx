"use client";
import { useEffect, useState } from "react";
import { Brand } from "../ui";

export const REPO = "https://github.com/konsuni/Blackwall";

export default function Nav() {
  const [p, setP] = useState(0);
  useEffect(() => {
    const on = () => {
      const h = document.documentElement.scrollHeight - window.innerHeight;
      setP(h > 0 ? window.scrollY / h : 0);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); };
  }, []);
  return (
    <header className="topbar site">
      <div className="topbar-in">
        <Brand />
        <nav className="site-links" aria-label="Хуудас">
          <a href="#how">Хэрхэн ажилладаг</a>
          <a href="#guard">Хамгаалалт</a>
          <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
        </nav>
        <div className="topbar-right">
          <a className="btn ghost sm hide-sm" href="/console/?demo=1">Жишээгээр үзэх</a>
          <a className="btn solid sm" href="/console/">Консол нээх</a>
        </div>
      </div>
      <i className="progress" style={{ transform: `scaleX(${p})` }} aria-hidden />
    </header>
  );
}
