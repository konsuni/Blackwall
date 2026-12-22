import { Fira_Code, Fira_Sans, Fira_Sans_Extra_Condensed } from "next/font/google";
import "./globals.css";

const text = Fira_Sans({ subsets: ["latin", "cyrillic", "cyrillic-ext"], weight: ["400", "500", "600", "700"], variable: "--font-text" });
const display = Fira_Sans_Extra_Condensed({ subsets: ["latin", "cyrillic", "cyrillic-ext"], weight: ["700", "800", "900"], variable: "--font-display" });
const mono = Fira_Code({ subsets: ["latin", "cyrillic", "cyrillic-ext"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata = {
  title: "Blackwall: AI SOC triage",
  description: "Wazuh-ийн alert бүрийг AI агентаар шинжилж, хуурамч дохиог хааж, жинхэнэ халдлагыг шинжээчид арга хэмжээний саналтай нь өгдөг.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="mn" className={`${text.variable} ${display.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
