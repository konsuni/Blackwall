"use client";
import { useEffect, useState } from "react";
import { Brand } from "../ui";

export const REPO = "https://github.com/konsuni/Blackwall";

export default function Nav() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={`nav ${scrolled ? "scrolled" : ""}`}>
      <div className="nav-in">
        <Brand />
        <nav className="nav-links" aria-label="Хуудас">
          <a href="#how">Яаж ажилладаг</a>
          <a href="#proof">Үр дүн</a>
        </nav>
        <div className="nav-cta">
          <a className="btn ghost sm hide-sm" href="/console/">Шууд хяналт</a>
          <a className="btn solid sm" href="/console/?demo=1">Туршиж үзэх</a>
        </div>
      </div>
    </header>
  );
}
