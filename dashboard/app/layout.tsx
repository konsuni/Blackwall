import { Onest } from "next/font/google";
import "./globals.css";

const sans = Onest({ subsets: ["latin", "cyrillic", "cyrillic-ext"], weight: ["400", "500", "600", "700", "800"], variable: "--font-sans" });

export const metadata = {
  title: "Blackwall: компанийн AI харуул",
  description: "Компанийн компьютерүүдийг өдөр шөнөгүй хянаж, аюул гарвал энгийн үгээр тайлбарлаад, зогсоох уу гэж асуудаг AI.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="mn" className={sans.variable}>
      <body>{children}</body>
    </html>
  );
}
