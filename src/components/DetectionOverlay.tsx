// src/components/DetectionOverlay.tsx
'use client';

type BoxA = { x: number; y: number; w: number; h: number; confidence?: number };
type BoxB = { x1: number; y1: number; x2: number; y2: number; score?: number };
type AnyDet = { label?: string } & Partial<{ box: BoxA }> & Partial<BoxB>;

export function DetectionOverlay({
  imageBase64,
  detections,
  imgWidth,
  imgHeight,
}: {
  imageBase64: string;
  detections: AnyDet[];
  imgWidth: number;
  imgHeight: number;
}) {
  const toPct = (n: number, total: number) => (n / Math.max(1, total)) * 100;

  const norm = (d: AnyDet) => {
    if (d.box) {
      const { x = 0, y = 0, w = 1, h = 1, confidence } = d.box;
      return { x, y, w, h, score: confidence ?? 0.5 };
    } else {
      const { x1 = 0, y1 = 0, x2 = 1, y2 = 1, score = 0.5 } = d as BoxB;
      return { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1), score };
    }
  };

  return (
    <div className="imgWrap">
      <img
        src={imageBase64.startsWith('data:') ? imageBase64 : `data:image/jpeg;base64,${imageBase64}`}
        alt="uploaded"
        style={{ width: '100%', display: 'block' }}
      />
      {Array.isArray(detections) &&
        detections.map((raw, i) => {
          const d = norm(raw);
          const left = toPct(d.x, imgWidth);
          const top = toPct(d.y, imgHeight);
          const w = toPct(d.w, imgWidth);
          const h = toPct(d.h, imgHeight);
          return (
            <div
              key={i}
              className="overlayBox"
              style={{ left: `${left}%`, top: `${top}%`, width: `${w}%`, height: `${h}%` }}
              title={`${raw.label ?? 'damage'} ${(d.score * 100).toFixed(0)}%`}
            />
          );
        })}
    </div>
  );
}
