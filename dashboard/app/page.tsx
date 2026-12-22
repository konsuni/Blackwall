import Nav from "../components/landing/Nav";
import Hero from "../components/landing/Hero";
import { Cta, Footer, Guard, How, Proof } from "../components/landing/Sections";

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <How />
        <Proof />
        <Guard />
        <Cta />
      </main>
      <Footer />
    </>
  );
}
