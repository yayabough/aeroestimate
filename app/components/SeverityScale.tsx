"use client";
import React from "react";

export default function SeverityScale({ score }: { score: number }) {
  const idx = Math.round(Math.max(0, Math.min(1, score)) * 4); // 0..4
  const labels = ["Very low","Low","Moderate","High","Severe"];
  return (
    <div className="sev">
      <div className="bar">
        {Array.from({length:5}).map((_,i)=>(
          <span key={i} className={`seg ${i<=idx?"on":""}`} aria-hidden />
        ))}
      </div>
      <div className="label">{labels[idx]}</div>
      <style jsx>{`
        .sev{display:grid;gap:6px}
        .bar{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
        .seg{height:10px;border-radius:6px;background:#122031;border:1px solid #1c2a3c}
        .seg.on{background:linear-gradient(90deg,#2ecc71,#f1c40f 55%,#e74c3c);border-color:#2b3f59}
        .label{font-size:12px;color:var(--muted)}
        @media (max-width:560px){ .seg{height:12px} }
      `}</style>
    </div>
  );
}
