"use client";
import * as React from "react";

/**
 * PriceMeter — ultra-simple animated gauge
 * - Segments: left third green, middle yellow, right third red
 * - While loading: needle sweeps; on settle: locks to value
 * - If `target` (baseline) is provided: shows savings vs baseline
 * - No external libs. All inline styles. Kid-simple.
 */
export default function PriceMeter(props: {
  value: number;            // Likely total from GPT (required)
  target?: number;          // Optional baseline from GPT (if it found one)
  currency?: string;        // e.g. "CAD"
  loading?: boolean;        // true while analyzing
  label?: string;           // optional heading
}) {
  const {
    value,
    target,
    currency = "USD",
    loading = false,
    label = "Price Meter",
  } = props;

  // Gauge geometry
  const W = 260, H = 150, CX = 130, CY = 140, R = 120;
  const START = -120, END = 120; // degrees (semi-circle)
  const deg2rad = (d:number)=> (Math.PI/180)*d;

  // Map value to a 0..1 position:
  // if target exists, 0.5 = target, <0.33 green, 0.33–0.66 yellow, >0.66 red.
  // if no target, pin to middle (0.5) so needle lands center-yellow.
  const ratio = (() => {
    if (!isFinite(value)) return 0.5;
    if (!target || !isFinite(target) || target <= 0) return 0.5;
    const r = value / target;           // 1 = at target
    const clamped = Math.max(0, Math.min(1.5, r)); // clamp
    // 0 → far-left, 1 → at target, >1 moves toward red.
    // Normalize 0..1.5 to 0..1 range for sweep.
    return clamped / 1.5;
  })();

  // Animated needle angle
  const [angle, setAngle] = React.useState(START);
  const targetAngle = START + (END - START) * (loading ? 0 : ratio);

  // Loading sweep → settle
  React.useEffect(() => {
    let raf = 0, stop = false;
    if (loading) {
      // Ping-pong sweep while loading
      let dir = 1, a = START, last = performance.now();
      const loop = (t:number) => {
        if (stop) return;
        const dt = Math.min(40, t - last); last = t;
        a += dir * (dt * 0.12);               // speed
        if (a > END) { a = END; dir = -1; }
        if (a < START) { a = START; dir = 1; }
        setAngle(a);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      return () => { stop = true; cancelAnimationFrame(raf); };
    } else {
      // Ease to final angle
      const from = angle, to = targetAngle, t0 = performance.now(), D = 600;
      const ease = (p:number)=>1 - Math.pow(1-p, 3);
      const anim = (t:number) => {
        const p = Math.min(1, (t - t0)/D);
        setAngle(from + (to - from) * ease(p));
        if (p < 1) raf = requestAnimationFrame(anim);
      };
      raf = requestAnimationFrame(anim);
      return () => cancelAnimationFrame(raf);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, targetAngle]);

  // Arc path helper
  function arcPath(startDeg:number, endDeg:number) {
    const a0 = deg2rad(startDeg), a1 = deg2rad(endDeg);
    const x0 = CX + R * Math.cos(a0), y0 = CY + R * Math.sin(a0);
    const x1 = CX + R * Math.cos(a1), y1 = CY + R * Math.sin(a1);
    const largeArc = (endDeg - startDeg) > 180 ? 1 : 0;
    return `M ${x0.toFixed(3)} ${y0.toFixed(3)} A ${R} ${R} 0 ${largeArc} 1 ${x1.toFixed(3)} ${y1.toFixed(3)}`;
  }

  // Needle end
  const nx = CX + (R - 20) * Math.cos(deg2rad(angle));
  const ny = CY + (R - 20) * Math.sin(deg2rad(angle));

  const money = new Intl.NumberFormat("en-US", { style: "currency", currency });
  const showSavings = isFinite(value) && isFinite(target || NaN) && (target! > 0);
  const savingsAbs = showSavings ? Math.max(0, (target as number) - value) : 0;
  const savingsPct = showSavings && target! > 0 ? Math.max(0, Math.round((savingsAbs / (target as number))*100)) : 0;

  return (
    <div style={{
      border: "1px solid #1f2937",
      borderRadius: 16,
      padding: 12,
      background: "linear-gradient(180deg, rgba(255,255,255,.03), rgba(255,255,255,.01))"
    }}>
      <div style={{display:"flex",alignItems:"center",gap:16,flexWrap:"wrap"}}>
        {/* Gauge */}
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Price meter gauge">
          <defs>
            <filter id="shadow"><feDropShadow dx="0" dy="1" stdDeviation="2" floodOpacity=".35"/></filter>
          </defs>
          {/* Segments: green / yellow / red */}
          <path d={arcPath(START, START + (END-START)/3)} stroke="#22c55e" strokeWidth="16" fill="none" strokeLinecap="round" />
          <path d={arcPath(START + (END-START)/3, START + 2*(END-START)/3)} stroke="#eab308" strokeWidth="16" fill="none" strokeLinecap="round" />
          <path d={arcPath(START + 2*(END-START)/3, END)} stroke="#f97316" strokeWidth="16" fill="none" strokeLinecap="round" />
          {/* Needle */}
          <line x1={CX} y1={CY} x2={nx} y2={ny} stroke="#fff" strokeWidth="3" filter="url(#shadow)" />
          <circle cx={CX} cy={CY} r="6" fill="#fff" />
        </svg>

        {/* Readouts */}
        <div style={{display:"grid",gap:6,minWidth:200}}>
          <div style={{fontSize:12,opacity:.7}}>{label}</div>
          <div style={{fontSize:22,fontWeight:800}}>{money.format(Math.max(0, Math.round(value||0)))}</div>

          {showSavings ? (
            <div>
              <div style={{fontSize:12,opacity:.7}}>You could save</div>
              <div style={{fontSize:18,fontWeight:700}}>
                {money.format(Math.max(0, Math.round(savingsAbs)))} ({savingsPct}%)
              </div>
            </div>
          ) : (
            <div style={{fontSize:12,opacity:.7}}>Baseline unavailable (GPT-only estimate)</div>
          )}
        </div>
      </div>
    </div>
  );
}
