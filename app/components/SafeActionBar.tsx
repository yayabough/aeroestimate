"use client";
import React from "react";

export default function SafeActionBar({
  savings, horizonLabel, onPrimary,
}: { savings: string; horizonLabel: string; onPrimary: () => void }) {
  return (
    <div className="bar" role="region" aria-label="Actions">
      <div className="save">
        <small>SAVE</small>
        <b>{savings}</b>
        <span className="vs">vs {horizonLabel}</span>
      </div>
      <button className="btn primary" onClick={onPrimary}>Get my DIY plan</button>

      <style jsx>{`
        .bar{
          position:sticky; bottom:0; z-index:30;
          display:flex; gap:12px; align-items:center;
          padding:12px 14px calc(12px + env(safe-area-inset-bottom));
          background:rgba(10,15,20,.92); border-top:1px solid #203044;
          backdrop-filter: blur(8px);
        }
        .save{flex:1;display:flex;align-items:baseline;gap:8px;padding:8px 10px;border:1px solid #294a3a;background:#0f1a16;border-radius:12px}
        .save small{font-size:11px;color:#a4e3c1;letter-spacing:.4px}
        .save b{font-size:18px}
        .save .vs{color:var(--muted);font-size:12px}
        .btn.primary{min-width:44%;padding:12px 14px;border-radius:12px}
      `}</style>
    </div>
  );
}
