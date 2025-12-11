'use client';

type Normalized = {
  label?: string;
  component?: string;
  reason?: string;
  confidence?: number; // 0..1
  bbox?: [number, number, number, number]; // [x0,y0,x1,y1] normalized 0..1
};

// Legacy tolerant shapes you had:
type BoxA = { x: number; y: number; w: number; h: number; confidence?: number };
type BoxB = { x1: number; y1: number; x2: number; y2: number; score?: number };
type AnyDet = Partial<Normalized> & Partial<{ box: BoxA }> & Partial<BoxB> & { label?: string };

function clamp01(n: number) {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function normalizeDet(d: AnyDet, imgW?: number, imgH?: number): Required<Normalized> {
  // 1) Preferred: normalized bbox already provided
  if (Array.isArray(d.bbox) && d.bbox.length === 4) {
    const [x0, y0, x1, y1] = d.bbox.map(clamp01);
    return {
      label: d.label || d.component || 'damage',
      component: d.component || d.label || 'damage',
      reason: d.reason || '',
      confidence: typeof d.confidence === 'number' ? d.confidence : 0.7,
      bbox: [x0, y0, x1, y1],
    };
  }

  // 2) Legacy A: { box:{x,y,w,h} } in pixels
  if ((d as any).box && typeof (d as any).box === 'object') {
    const b = (d as any).box as BoxA;
    const W = Math.max(1, imgW || 1);
    const H = Math.max(1, imgH || 1);
    const x0 = clamp01((b.x || 0) / W);
    const y0 = clamp01((b.y || 0) / H);
    const x1 = clamp01(((b.x || 0) + (b.w || 0)) / W);
    const y1 = clamp01(((b.y || 0) + (b.h || 0)) / H);
    return {
      label: d.label || d.component || 'damage',
      component: d.component || d.label || 'damage',
      reason: d.reason || '',
      confidence: typeof b.confidence === 'number' ? b.confidence : (typeof d.confidence === 'number' ? d.confidence : 0.7),
      bbox: [x0, y0, x1, y1],
    };
  }

  // 3) Legacy B: { x1,y1,x2,y2 } in pixels
  if (typeof d.x1 === 'number' && typeof d.y1 === 'number' && typeof d.x2 === 'number' && typeof d.y2 === 'number') {
    const W = Math.max(1, imgW || 1);
    const H = Math.max(1, imgH || 1);
    const x0 = clamp01((d.x1 as number) / W);
    const y0 = clamp01((d.y1 as number) / H);
    const x1 = clamp01((d.x2 as number) / W);
    const y1 = clamp01((d.y2 as number) / H);
    return {
      label: d.label || d.component || 'damage',
      component: d.component || d.label || 'damage',
      reason: d.reason || '',
      confidence: typeof d.confidence === 'number' ? d.confidence : (typeof (d as any).score === 'number' ? (d as any).score : 0.7),
      bbox: [x0, y0, x1, y1],
    };
  }

  // Fallback: full frame
  return {
    label: d.label || d.component || 'damage',
    component: d.component || d.label || 'damage',
    reason: d.reason || '',
    confidence: typeof d.confidence === 'number' ? d.confidence : 0.7,
    bbox: [0.05, 0.05, 0.95, 0.95],
  };
}

export default function DetectionOverlay({
  imageBase64,
  detections,
  imgWidth,
  imgHeight,
}: {
  imageBase64: string;                  // dataURL or raw base64
  detections: AnyDet[];                 // from /api/analyze .analysis.detections
  imgWidth?: number;                    // optional (only needed for legacy pixel coords)
  imgHeight?: number;                   // optional
}) {
  const src = imageBase64.startsWith('data:')
    ? imageBase64
    : `data:image/jpeg;base64,${imageBase64}`;

  const dets = Array.isArray(detections) ? detections : [];

  return (
    <div style={{ position: 'relative' }}>
      <img src={src} alt="preview" style={{ width: '100%', display: 'block', borderRadius: 12 }} />
      {dets.map((raw, i) => {
        const d = normalizeDet(raw, imgWidth, imgHeight);
        const [x0, y0, x1, y1] = d.bbox;
        const left = `${x0 * 100}%`;
        const top = `${y0 * 100}%`;
        const w = `${(x1 - x0) * 100}%`;
        const h = `${(y1 - y0) * 100}%`;
        const pct = Math.round((d.confidence || 0) * 100);

        return (
          <div key={i} style={{ position: 'absolute', left, top, width: w, height: h, pointerEvents: 'none' }}>
            <div
              title={`${d.component} — ${pct}%`}
              style={{
                position: 'absolute',
                inset: 0,
                border: '2px solid #12d1a6',
                borderRadius: 10,
                boxShadow: '0 0 16px rgba(18,209,166,.45) inset',
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: -22,
                fontSize: 12,
                background: 'rgba(0,0,0,.65)',
                color: '#e8eef6',
                padding: '2px 6px',
                borderRadius: 6,
                pointerEvents: 'none',
              }}
            >
              {d.component || d.label} · {pct}%
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Also export named for flexibility
export { DetectionOverlay };
