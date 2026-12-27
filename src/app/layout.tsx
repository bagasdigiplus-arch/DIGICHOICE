import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import {PwaProvider} from "@/components/PwaInstall";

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

export const viewport:Viewport={width:"device-width",initialScale:1,viewportFit:"cover",themeColor:"#2457d6"};

export const metadata: Metadata = {
  manifest: "/manifest.webmanifest",
  appleWebApp: {capable:true,title:"DigiChoice",statusBarStyle:"default"},
  title: "DIGI CHOICE — Digimap Retail Suite",
  description:
    "Compare Smart, Bundle Right, Checkout Fast. Aplikasi web konsultasi ekosistem Apple, Tiered Casing Bundle, Trade-In Laku6, Proteksi Qoala, dan Simulasi Cicilan.",
  icons: {
    icon: "/assets/digichoice-logo-256.png",
    shortcut: "/assets/digichoice-logo-256.png",
    apple: "/assets/digichoice-icon-180.png",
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
        <Suspense
          fallback={
            <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 dark:bg-slate-950 dark:text-slate-300 text-sm font-medium">
              Memuat DIGI CHOICE...
            </div>
          }
        >
          <PwaProvider>{children}</PwaProvider>
        </Suspense>
      </body>
    </html>
  );
}
