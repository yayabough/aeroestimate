"use client";
import React from "react";

type Id = "h24"|"d7"|"d30"|"m3"|"m6"|"y1";
export default function HorizonChips({
  items, selected, onChange,
}: {
  items: { id: Id; label: string; severityPct?: number }[];
  selected: Id; onChange: (id: Id) => void;
}) {
  return (
    <div className="chips" role="tablist" aria-label="Repair delay horizons">
      {items.map(it => {
        const sev = Math.max(0, Math.min(1, it.severityPct ?? 0));
        return (
          <button key={it.id} role="tab" aria-selected={selected===it.id}
            className={`chip ${selected===it.id?"on":""}`}
            onClick={() => onChange(it.id)}>
            <span className="dot" style={{ transform:`scale(${0.8+0.6*sev})` }} />
            {it.label}
          </button>
        );
      })}
      <style jsx>{`
        .chips{display:flex;gap:8px;overflow-x:auto;-webkit-overflow-scrolling:touch;padding:6px 2px}
        .chip{border:1px solid var(--edge);background:#0a1016;color:var(--txt);padding:8px 10px;border-radius:999px}
        .chip.on{border-color:#2b8cff;background:#10233a}
        .dot{width:8px;height:8px;border-radius:50%;background:linear-gradient(90deg,#2ecc71,#f1c40f 55%,#e74c3c);margin-right:8px;display:inline-block}
      `}</style>
    </div>
  );
}
