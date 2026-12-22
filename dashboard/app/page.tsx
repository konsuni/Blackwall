import Nav from "../components/landing/Nav";
import Hero from "../components/landing/Hero";
import Story from "../components/landing/Story";
import { Cta, Footer, Guard } from "../components/landing/Sections";

export default function Landing() {
  return (
    <div className="site">
      <Nav />
      <main>
        <Hero />
        <Story />
        <Guard />
        <Cta />
      </main>
      <Footer />
    </div>
  );
}
