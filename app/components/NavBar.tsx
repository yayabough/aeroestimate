// app/components/NavBar.tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export default function NavBar() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <header className="siteHeader" role="banner">
      <div className="headerInner">
        <Link href="/" className="brand" aria-label="AeroEstimate Home">
          <LogoMark />
          <span className="wordmark">AEROESTIMATE</span>
        </Link>

        <button
          className="navToggle"
          aria-expanded={open}
          aria-controls="primaryNav"
          onClick={() => setOpen((v) => !v)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
          </svg>
          <span className="sr">Menu</span>
        </button>

        <nav id="primaryNav" className={`nav ${open ? "is-open" : ""}`} aria-label="Primary">
          <Link href="/" className="pill">Home</Link>
          <Link href="/analyze" className="pill">Analyze</Link>
          <Link href="/how-it-works" className="pill">How it works</Link>
          <Link href="/about" className="pill">About</Link>
          <Link href="/analyze" className="cta">Start free analysis</Link>
        </nav>
      </div>
    </header>
  );
}

function LogoMark() {
  return (
    <svg className="logoMark" viewBox="0 0 120 120" role="img" aria-label="AeroEstimate logo">
      <defs>
        <radialGradient id="disc" cx="50%" cy="45%" r="70%">
          <stop offset="0%" stopColor="#15d0a6" stopOpacity=".75"/>
          <stop offset="55%" stopColor="#1aa0ff" stopOpacity=".35"/>
          <stop offset="100%" stopColor="#0a0f14" stopOpacity="0"/>
        </radialGradient>
        <linearGradient id="ring" x1="0" x2="1">
          <stop offset="0%" stopColor="#1aa0ff"/><stop offset="100%" stopColor="#15d0a6"/>
        </linearGradient>
      </defs>

      {/* badge */}
      <circle cx="60" cy="52" r="44" fill="url(#disc)" stroke="url(#ring)" strokeWidth="2"/>
      <path d="M30 52a30 30 0 0 1 60 0" fill="none" stroke="#1aa0ff" strokeWidth="8" strokeLinecap="round"/>
      <path d="M44 66l12 12 22-26" fill="none" stroke="#15d0a6" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/>

      {/* spinning tire under the badge */}
      <g transform="translate(60,102)">
        <circle r="12" fill="#0b1118" />
        <circle r="11" fill="none" stroke="#172233" strokeWidth="4"/>
        <circle className="tire" r="10" fill="none" stroke="#1aa0ff" strokeWidth="2" strokeDasharray="6 8" />
      </g>
    </svg>
  );
}
