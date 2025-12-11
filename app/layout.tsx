// app/layout.tsx
import "./globals.css";
import "./theme.css";
import Link from "next/link";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import Image from "next/image";
import { Inter } from "next/font/google";
import "app/components/TimelineBar.css";


const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "600", "800", "900"],
  display: "swap",
});

export const metadata = {
  title: "AeroEstimate",
  description: "Precision repair intelligence",
};

const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "support@aeroestimate.app";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#070b10" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="AeroEstimate" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      </head>

      {/* ✅ apply the Inter font without shifting */}
      <body className={inter.className}>
        {/* SINGLE STICKY NAV (Home/Analyze only) */}
        <div className="ae-nav">
          <div className="container ae-nav-inner">
            <Link
              href="/"
              className="ae-brand"
              aria-label="AeroEstimate Home"
              style={{ display: "flex", alignItems: "center", gap: 8 }}
            >
              
              <span className="ae-brand-word">AeroEstimate</span>
            </Link>

        <nav className="ae-links" aria-label="Primary">
  <Link className="ae-tab" href="/">Home</Link>
  <Link className="ae-tab ae-tab--primary" href="/analyze">Analyze</Link>
  <Link className="ae-tab" href="/#account">Account</Link>
</nav>
          </div>
        </div>

        {/* CONTENT */}
        <div className="ae-shell container">{children}</div>

        

        {/* Analytics inside <body> */}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
