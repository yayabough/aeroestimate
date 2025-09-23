// src/app/layout.tsx
import './globals.css';
import './theme.css';
import Link from 'next/link';

export const metadata = {
  title: 'Car Scratch Analyzer',
  description: 'AI mechanic in your pocket',
};

const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'support@carfix.ai';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* --- Mobile-critical metas (additions) --- */}
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#0b0f14" />

        {/* iOS web app / icons (you already had these) */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Car Flaws" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />

        {/* Fonts (kept) */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&family=Orbitron:wght@600;800&display=swap"
          rel="stylesheet"
        />
      </head>

      <body>
        {/* HEADER */}
        <div style={{ borderBottom: '1px solid rgba(255,255,255,.06)' }}>
          <header
            className="container"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingTop: 'env(safe-area-inset-top)' }}
            role="banner"
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <img src="/logo.svg" alt="Car Scratch Analyzer logo" style={{ height: 40 }} />
              <span style={{ fontFamily: 'Orbitron', fontSize: 18, letterSpacing: .3 }}>CAR SCRATCH ANALYZER</span>
            </div>

            <nav style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }} aria-label="Primary">
              <Link className="tab" href="/">Home</Link>
              <Link className="tab" href="/analyze">Analyze</Link>
              <Link className="tab" href="/how-it-works">How it works</Link>
              <Link className="tab" href="/about">About</Link>
            </nav>
          </header>
        </div>

        {/* PARALLAX DECOR (optional assets in /public) */}
        <div className="parallax" style={{ overflowX: 'hidden' }}>
          {/* If these cause horizontal scroll on small screens, keep them but ensure images are max-width:100% in CSS */}
          <div className="layer layer--slow"><img src="/car-part-hood.png" alt="" aria-hidden="true" /></div>
          <div className="layer layer--fast"><img src="/car-part-wheel.png" alt="" aria-hidden="true" /></div>

          {/* Page content */}
          {children}

          {/* FOOTER */}
          <footer className="footer" role="contentinfo">
            <div
              className="container"
              style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: 16 }}
            >
              <div>
                <h3>AI mechanic, on demand</h3>
                <p className="mt-2">
                  Snap a photo → get a clear damage report and estimated repair costs. Works great on mobile.
                </p>
                <p className="mt-2">
                  <small>Contact: <a href={`mailto:${CONTACT}`}>{CONTACT}</a></small>
                </p>
              </div>
              <div>
                <h3>Company</h3>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                  <li><Link href="/about">About</Link></li>
                  <li><Link href="/partners">Partnerships</Link></li>
                  <li><Link href="/contact">Contact</Link></li>
                </ul>
              </div>
              <div>
                <h3>Legal</h3>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                  <li><Link href="/privacy">Privacy</Link></li>
                  <li><Link href="/disclaimer">Disclaimer &amp; Liability</Link></li>
                  <li><Link href="/terms">Terms</Link></li>
                </ul>
              </div>
              <div>
                <h3>Learn</h3>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                  <li><Link href="/how-it-works">How it works</Link></li>
                  <li><Link href="/faq">FAQ</Link></li>
                </ul>
              </div>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
