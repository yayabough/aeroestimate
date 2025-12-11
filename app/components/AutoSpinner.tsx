"use client";

import React from "react";

/**
 * AutoSpinner
 * Accessible loading overlay with subtle animations and reduced-motion support.
 * Usage: <AutoSpinner label="Analyse de la photo…" />
 */
export default function AutoSpinner({ label = "Analyse en cours…" }: { label?: string }) {
  return (
    <div
      className="ae-overlay"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
    >
      <div className="ae-card">
        <div className="ae-orbit" aria-hidden="true">
          <div className="ae-car" aria-hidden="true">🚗</div>
          <div className="ae-wind" aria-hidden="true" />
        </div>
        <div className="ae-label">{label}</div>
      </div>

      <style jsx>{`
        .ae-overlay {
          position: fixed;
          inset: 0;
          display: grid;
          place-items: center;
          background: rgba(5, 8, 13, 0.55);
          backdrop-filter: blur(2px);
          z-index: 60;
        }

        .ae-card {
          display: grid;
          gap: 12px;
          place-items: center;
          padding: 18px 22px;
          border-radius: 16px;
          background: #0b1016;
          border: 1px solid #1b2330;
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.35);
        }

        .ae-orbit {
          position: relative;
          width: 72px;
          height: 72px;
          border-radius: 999px;
          border: 3px solid rgba(255, 255, 255, 0.12);
          animation: spin 1.2s linear infinite;
        }

        .ae-car {
          position: absolute;
          left: 50%;
          top: -10px;
          transform: translateX(-50%);
          font-size: 20px;
          filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6));
        }

        .ae-wind {
          position: absolute;
          right: 6px;
          top: 50%;
          width: 18px;
          height: 6px;
          border-top: 2px solid rgba(255, 255, 255, 0.35);
          border-bottom: 2px solid rgba(255, 255, 255, 0.2);
          transform: translateY(-50%) skewX(-20deg);
          animation: wind 0.8s ease-in-out infinite;
        }

        .ae-label {
          color: #e6edf3;
          font-size: 14px;
        }

        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }

        @keyframes wind {
          0%,
          100% {
            opacity: 0.2;
            right: 6px;
          }
          50% {
            opacity: 1;
            right: 12px;
          }
        }

        /* Accessibility: respect reduced-motion preferences */
        @media (prefers-reduced-motion: reduce) {
          .ae-orbit {
            animation: none;
          }
          .ae-wind {
            animation: none;
          }
        }
      `}</style>
    </div>
  );
}
