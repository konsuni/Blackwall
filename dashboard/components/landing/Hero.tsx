import OfficeScene from "../OfficeScene";

export default function Hero() {
  return (
    <section className="hero">
      <div className="frame hero-copy">
        <h1 className="hero-h">Танай компанийн AI харуул.</h1>
        <p className="hero-sub">
          Blackwall компьютер бүрийг өдөр шөнөгүй хардаг. Аюултай юм гарвал энгийн үгээр хэлээд, зогсоох уу гэж танаас асууна.
        </p>
        <div className="hero-cta">
          <a className="btn solid lg" href="/console/?demo=1">Туршиж үзэх</a>
          <a className="btn ghost lg" href="/console/">Шууд хяналт</a>
        </div>
      </div>
      <div className="frame wide">
        <OfficeScene />
      </div>
    </section>
  );
}
