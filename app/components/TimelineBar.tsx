"use client";

import React from "react";

export type HorizonKey = "h24" | "d7" | "d30" | "m3" | "m6" | "y1";
type HorizonLabel = "24h" | "7d" | "30d" | "3mo" | "6mo" | "1y";

export type HorizonItem = {
  id: HorizonKey;
  label: HorizonLabel;
  severity: number; // 0..1
  note: string;
};

export interface TimelineBarProps {
  valueIndex: number;
  onChange: (index: number) => void;
  horizons: HorizonItem[]; // expected length 6 in order
  showLabels?: boolean;
}

export default function TimelineBar({
  valueIndex,
  onChange,
  horizons,
  showLabels = true,
}: TimelineBarProps) {
  const count = Math.max(1, horizons.length - 1);
  const clamped = Math.max(0, Math.min(horizons.length - 1, valueIndex));
  const pct = (clamped / count) * 100;

  return (
    <div className="tw-timeline" role="group" aria-label="Delay horizon">
      <div className="tw-bar">
        <div className="tw-track" />
        <div className="tw-progress" style={{ width: `${pct}%` }} />
        <div className="tw-ticks" aria-hidden="true">
          {horizons.map((h, i) => (
            <button
              key={h.id}
              type="button"
              className={`tw-tick${i === clamped ? " active" : ""}`}
              style={{ left: `${(i / count) * 100}%` }}
              onClick={() => onChange(i)}
              aria-label={`${h.label}. Severity ${Math.round(
                h.severity * 100
              )}%. ${h.note}`}
            />
          ))}
        </div>
        <div className="tw-thumb" style={{ left: `${pct}%` }}>
          <div className="tw-thumb-dot" />
        </div>
        <input
          className="tw-range"
          type="range"
          min={0}
          max={horizons.length - 1}
          step={1}
          value={clamped}
          onChange={(e) => onChange(Number(e.currentTarget.value))}
          aria-valuemin={0}
          aria-valuemax={horizons.length - 1}
          aria-valuenow={clamped}
          aria-label="Select time horizon"
          aria-valuetext={`${horizons[clamped]?.label} – ${Math.round(horizons[clamped]?.severity*100)}% severity`}

        />
      </div>

      {showLabels && (
        <div className="tw-labels" aria-hidden="true">
          {horizons.map((h, i) => (
            <span
              key={`lbl-${h.id}`}
              className={`tw-label${i === clamped ? " current" : ""}`}
              style={{ left: `${(i / count) * 100}%` }}
            >
              {h.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
