"use client";
import React, { useMemo, useState } from "react";

type Currency = "USD" | "CAD";

type Breakdown = {
  laborNum?: number;
  partsNum?: number;
  paintNum?: number;
  laborUI?: string;
  partsUI?: string;
  paintUI?: string;
};

export default function SummaryHero({
  estimateNow,
  savings,
  savingsPct,             // optional: show “% saved”
  horizonLabel,
  drivable,
  currency,
  breakdown,              // optional: enables peek bar + mini breakdown
  onGetDIY,
}: {
  estimateNow: string;
  savings: string;
  savingsPct?: number;
  horizonLabel: string;
  drivable: boolean;
  currency: Currency;
  breakdown?: Breakdown;
  onGetDIY: () => void;
}) {
  const [open, setOpen] = useState(false);

  const seg = useMemo(() => {
    const ln = Number(breakdown?.laborNum ?? 0);
    const pn = Number(breakdown?.partsNum ?? 0);
    const cn = Number(breakdown?.paintNum ?? 0);
    const total = Math.max(0, ln + pn + cn);
    return {
      total,
      hasData: total > 0,
      widths: total > 0 ? {
        labor: `${(ln / total) * 100}%`,
        parts: `${(pn / total) * 100}%`,
        paint: `${(cn / total) * 100}%`,
      } : { labor: "0%", parts: "0%", paint: "0%" },
    };
  }, [breakdown?.laborNum, breakdown?.partsNum, breakdown?.paintNum]);

  return (
    <section className="hero">
      <div className="hero-row">
        {/* Estimated total + peek bar */}
        <div
          className="kpi totalWrap"
          role="button"
          aria-expanded={open}
          onClick={() => seg.hasData && setOpen((o) => !o)}
          onMouseEnter={() => seg.hasData && setOpen(true)}
          onMouseLeave={() => seg.hasData && setOpen(false)}
        >
          <small>Estimated total</small>
          {/* key forces a tiny re-anim when value changes */}
          <b className="num anim" key={estimateNow}>{estimateNow}</b>
          <div className="rowSub">
            <span className="sub">now ({currency})</span>
            {seg.hasData && <span className={`chev ${open ? "up" : "down"}`} aria-hidden />}
          </div>

          {/* Peek bar always visible if we have data */}
          {seg.hasData && (
            <div className="peekBar" aria-hidden>
              <span className="bar labor" style={{ width: seg.widths.labor }} />
              <span className="bar parts" style={{ width: seg.widths.parts }} />
              <span className="bar paint" style={{ width: seg.widths.paint }} />
            </div>
          )}

          {/* Mini breakdown (expands inline) */}
          {open && seg.hasData && (
            <div className="miniBreak">
              <div className="stackedBar">
                <span className="bar labor" style={{ width: seg.widths.labor }} />
                <span className="bar parts" style={{ width: seg.widths.parts }} />
                <span className="bar paint" style={{ width: seg.widths.paint }} />
              </div>
              <ul className="rows">
                <li><small className="muted">Labor</small><b>{breakdown?.laborUI ?? "—"}</b></li>
                <li><small className="muted">Parts</small><b>{breakdown?.partsUI ?? "—"}</b></li>
                <li><small className="muted">Paint</small><b>{breakdown?.paintUI ?? "—"}</b></li>
              </ul>
            </div>
          )}
        </div>

        {/* Savings */}
        <div className="kpi good">
          <small>Save vs {horizonLabel}</small>
          <b className="num anim" key={savings}>{savings}</b>
          <span className="sub">
            {typeof savingsPct === "number"
              ? <>you avoid <b>{Math.round(savingsPct)}%</b> of future costs</>
              : <>if repaired now</>}
          </span>
        </div>

        {/* Drivable today */}
        <div className={`kpi ${drivable ? "" : "bad"}`}>
          <small>Drivable</small>
          <b className="num">{drivable ? "Yes" : "No"}</b>
          <span className="sub">today</span>
        </div>
      </div>

      <div className="hero-cta">
        <button className="btn primary block" onClick={onGetDIY}>Get my DIY plan</button>
      </div>

      <style jsx>{`
        .hero{padding:12px;border:1px solid var(--border);border-radius:14px;background:#0f151d}
        .hero-row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
        .kpi{background:#0b1016;border:1px solid var(--edge);border-radius:12px;padding:10px}
        .kpi.good{border-color:#2a5743;background:#0f1a16}
        .kpi.bad{border-color:#5a2b33;background:#2a1417}
        .kpi small{color:var(--muted);font-size:12px}
        .num{font-size:20px;letter-spacing:.2px;display:block;margin-top:2px}
        .sub{color:var(--muted);font-size:12px}
        .rowSub{display:flex; align-items:center; justify-content:space-between; gap:8px}
        .hero-cta{margin-top:10px}

        /* Peek bar + mini breakdown */
        .totalWrap{cursor: pointer; user-select: none;}
        .chev{width:10px;height:10px;display:inline-block;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);transform:rotate(-45deg);transition:transform .18s ease;opacity:.8}
        .chev.up{ transform:rotate(135deg); }
        .peekBar{display:flex; gap:0; height:6px; border-radius:999px; overflow:hidden; background:#0e1621; border:1px solid rgba(255,255,255,.06); margin-top:6px;}
        .miniBreak{margin-top:10px; border:1px solid var(--border); border-radius:10px; padding:10px; background:#0b121a;}
        .stackedBar{height:48px; border-radius:10px; overflow:hidden; display:flex;}
        .bar{display:block; height:100%; transition:width .22s ease;}
        .labor{ background:#4da3ff; }
        .parts{ background:#19d1a5; }
        .paint{ background:#7cf7a0; }
        .rows{ list-style:none; margin:10px 0 0; padding:0; display:grid; grid-template-columns:1fr auto; gap:6px; }
        .rows li{ display:flex; justify-content:space-between; align-items:baseline; }
        .muted{ color:var(--muted); }

        /* Tiny value-change animation (CSS only) */
        .anim{ animation: popIn .18s ease; }
        @keyframes popIn{ 0%{opacity:.85; transform:scale(.985)} 50%{transform:scale(1.02)} 100%{opacity:1; transform:scale(1)} }

        @media (max-width:560px){
          .hero-row{grid-template-columns:1fr 1fr}
          .kpi:last-child{grid-column:1/-1}
          .stackedBar{height:42px;}
          .rows{gap:4px}
        }
      `}</style>
    </section>
  );
}
