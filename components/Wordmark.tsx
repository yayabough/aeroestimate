// components/Wordmark.tsx
"use client";

import React from "react";

/** AeroEstimate wordmark with spinning "o" wheel.
 *  - size: font-size in px or CSS string (e.g. "28px", "1.25rem")
 *  - className: extra classes if you want to inherit styles like .title or .gradient
 */
export default function Wordmark({
  size = "1em",
  className = "",
}: { size?: number | string; className?: string }) {
  const fs = typeof size === "number" ? `${size}px` : size;
  return (
    <span className={`ae-wordmark ${className}`} style={{ fontSize: fs }}>
      Aer
      <span className="ae-wheel" aria-hidden="true">
        <svg viewBox="0 0 100 100" className="ae-wheel-svg" role="img">
          {/* outer rim */}
          <circle cx="50" cy="50" r="44" fill="#0b1118" stroke="#284056" strokeWidth="8" />
          {/* spokes (8) */}
          <g stroke="#4da3ff" strokeWidth="6" strokeLinecap="round">
            <line x1="50" y1="10" x2="50" y2="30" />
            <line x1="50" y1="90" x2="50" y2="70" />
            <line x1="10" y1="50" x2="30" y2="50" />
            <line x1="90" y1="50" x2="70" y2="50" />
            <line x1="21" y1="21" x2="35" y2="35" />
            <line x1="79" y1="79" x2="65" y2="65" />
            <line x1="21" y1="79" x2="35" y2="65" />
            <line x1="79" y1="21" x2="65" y2="35" />
          </g>
          {/* hub */}
          <circle cx="50" cy="50" r="10" fill="#12d1a6" />
        </svg>
      </span>
      Estimate
    </span>
  );
}
