import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "DIGI CHOICE — Digimap Retail Suite",
  description:
    "Compare Smart, Bundle Right, Checkout Fast. Aplikasi web konsultasi ekosistem Apple, Tiered Casing Bundle, Trade-In Laku6, Proteksi Qoala, dan Simulasi Cicilan.",
  icons: {
    icon: "/assets/aistudio/Logo_DigiChoice_b10b7798.png",
    shortcut: "/assets/aistudio/Logo_DigiChoice_b10b7798.png",
    apple: "/assets/aistudio/Logo_DigiChoice_b10b7798.png",
  },
  openGraph: {
    title: "DIGI CHOICE — Digimap Retail Suite",
    description:
      "Compare Smart, Bundle Right, Checkout Fast. Aplikasi web konsultasi ekosistem Apple, Tiered Casing Bundle, Trade-In Laku6, Proteksi Qoala, dan Simulasi Cicilan.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${plusJakartaSans.variable} ${jetBrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body
        suppressHydrationWarning
        className="min-h-screen bg-slate-50 font-sans text-slate-900 dark:bg-slate-950 dark:text-slate-100"
      >
        {children}
      </body>
    </html>
  );
}
