"use client";

import Link from "next/link";
import React from "react";

/**
 * AeroEstimate wordmark with a spinning “o” (wheel).
 * - Inherits font-size from parent (so your .title clamp() still works)
 * - Respects prefers-reduced-motion
 * - If `href` is provided, becomes a <Link>
 */
export default function LogoWordmark({
  className = "",
  href,
  title = "AeroEstimate",
  ariaLabel = "AeroEstimate",
  spin = true,
}: {
  className?: string;
  href?: string;
  title?: string;
  ariaLabel?: string;
  spin?: boolean;
}) {
  const Inner = (
    <span className={`ae-wordmark ${className}`} aria-label={ariaLabel} title={title}>
      <span className="ae-wm-text">Aer</span>
      <span className={`ae-wm-wheel ${spin ? "spin" : ""}`} aria-hidden="true">
        <svg viewBox="0 0 100 100" width="1em" height="1em" role="img">
          <defs>
            <linearGradient id="rimG" x1="0" x2="1">
              <stop offset="0%" stopColor="var(--electric-blue)" />
              <stop offset="100%" stopColor="var(--teal)" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="46" fill="#0b1118" stroke="#284056" strokeWidth="6" />
          <circle cx="50" cy="50" r="26" fill="url(#rimG)" />
          <g stroke="#cfe4ff" strokeWidth="5" strokeLinecap="round">
            <line x1="50" y1="12" x2="50" y2="30" />
            <line x1="50" y1="70" x2="50" y2="88" />
            <line x1="12" y1="50" x2="30" y2="50" />
            <line x1="70" y1="50" x2="88" y2="50" />
            <line x1="21" y1="21" x2="34" y2="34" />
            <line x1="66" y1="66" x2="79" y2="79" />
          </g>
          <circle cx="50" cy="50" r="8" fill="#3ea3ff" />
        </svg>
      </span>
      <span className="ae-wm-text">Estimate</span>

      <style jsx>{`
        .ae-wordmark{
          display:inline-flex; align-items:center; gap:.08em;
          font-weight:900; letter-spacing:.2px; line-height:1;
        }
        .ae-wm-text{
          background: linear-gradient(92deg, var(--electric-blue), var(--teal) 60%, var(--mint));
          -webkit-background-clip:text; background-clip:text; color:transparent;
        }
        .ae-wm-wheel{
          display:inline-grid; place-items:center;
          width:1.05em; height:1.05em;
          transform-origin:50% 50%;
          translate:0 .04em; /* optic baseline align */
        }
        .ae-wm-wheel.spin{ animation: aeSpin 2.8s linear infinite; }
        @keyframes aeSpin { to { transform: rotate(360deg); } }
        @media (prefers-reduced-motion: reduce){ .ae-wm-wheel.spin{ animation:none; } }
      `}</style>
    </span>
  );
  return href ? (
    <Link href={href} aria-label={ariaLabel} className={className}>{Inner}</Link>
  ) : Inner;
}
