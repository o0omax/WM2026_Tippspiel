import type { Metadata, Viewport } from "next";
import "./globals.css";
import { BottomNav } from "./_components/bottom-nav";
import { DemoTimeBar } from "./_components/demo-time-bar";
import { IS_DEMO } from "@/lib/mode";
import { getNow } from "@/lib/time/server";
import { NowProvider } from "@/lib/time/now-context";

export const metadata: Metadata = {
  title: IS_DEMO ? "WM 2026 Tipprunde – Demo" : "WM 2026 Tipprunde",
  description: IS_DEMO
    ? "Portfolio-Demo einer Tipprunde zur Fußball-WM 2026 – mit Zeitreise durchs Turnier."
    : "Private Tipprunde zur Fußball-WM 2026",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "WM Tipp",
  },
  icons: {
    icon: "/icon-192.png",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#0B1E36",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Zentrale Zeitquelle: EIN Wert pro Request, an den Client durchgereicht.
  const now = await getNow();
  const demo = IS_DEMO ? await import("@/lib/demo/timeline") : null;

  return (
    <html lang="de">
      <body className="min-h-screen bg-[#0B1E36] text-slate-100 antialiased">
        <NowProvider nowIso={now.toISOString()}>
          {demo && (
            <DemoTimeBar
              presets={demo.DEMO_PRESETS}
              min={demo.DEMO_RANGE.min}
              max={demo.DEMO_RANGE.max}
            />
          )}
          {/* Platz für die fixe Bottom-Nav */}
          <div className="pb-20">{children}</div>
          <BottomNav />
        </NowProvider>
      </body>
    </html>
  );
}
