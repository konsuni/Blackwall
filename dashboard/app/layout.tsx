import { JetBrains_Mono, Onest } from "next/font/google";
import "./globals.css";

const sans = Onest({ subsets: ["latin", "cyrillic", "cyrillic-ext"], weight: ["400", "500", "700", "900"], variable: "--font-sans" });
const mono = JetBrains_Mono({ subsets: ["latin", "cyrillic", "cyrillic-ext"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata = { title: "Blackwall" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="mn" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
