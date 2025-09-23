// src/lib/localAnalyze.ts
export type AnalyzeResult = {
  message?: string;
  originalBase64: string;
  det: {
    width: number;
    height: number;
    detections: { x1: number; y1: number; x2: number; y2: number; score: number; label: string }[];
  };
  assessments: Array<{
    kind: string;
    panel: string;
    severity: 'minor' | 'moderate' | 'severe';
    areaCm2?: number;
    needsReplacement?: boolean;
    notes?: string;
  }>;
  estimate: {
    city?: string;
    currency: string;
    parts: Array<{ item: string; cost: number }>;
    labor: number;
    total: number;
  };
};

export async function localAnalyze(file: File, city?: string): Promise<AnalyzeResult> {
  const base64 = await fileToBase64(file);
  const img = await loadImage(base64);
  const { canvas, ctx } = makeCanvas(img.width, img.height);
  ctx.drawImage(img, 0, 0);

  // simple edge-based heuristic (fast & offline)
  const dets = detectEdges(ctx, img.width, img.height);

  // keep strongest 8 boxes
  const detsTop = dets.sort((a, b) => b.score - a.score).slice(0, 8);

  // Convert pixel area to pseudo cm² with clamp
  function pxToCm2(px: number, imgW: number, imgH: number) {
    const imgPx = imgW * imgH;
    const share = Math.min(1, Math.max(0, px / imgPx)); // 0..1
    const approxMaxPanel = 800; // max reasonable panel damage in cm²
    return Math.round(share * approxMaxPanel);
  }

  const assessments = detsTop.map((d, i) => {
    const w = Math.max(1, d.x2 - d.x1);
    const h = Math.max(1, d.y2 - d.y1);
    const areaCm2 = pxToCm2(w * h, img.width, img.height);
    const sev: 'minor' | 'moderate' | 'severe' =
      areaCm2 > 250 ? 'severe' : areaCm2 > 80 ? 'moderate' : 'minor';

    return {
      kind: 'scratch',
      panel: i % 2 ? 'front_bumper' : 'left_door',
      severity: sev,
      areaCm2,
      needsReplacement: false,
      notes: 'On-device heuristic',
    };
  });

  const parts = assessments.length ? [{ item: 'Paint & polish', cost: 120 }] : [];
  const labor = assessments.length ? 80 : 0;
  const total = parts.reduce((s, p) => s + p.cost, 0) + labor;

  return {
    message: 'Analyzed on-device (no server).',
    originalBase64: base64.replace(/^data:image\/(png|jpeg);base64,/, ''),
    det: { width: img.width, height: img.height, detections: detsTop },
    assessments,
    estimate: { city, currency: 'CAD', parts, labor, total },
  };
}

// helpers
function fileToBase64(file: File) {
  return new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}
function loadImage(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });
}
function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return { canvas: c, ctx };
}

function detectEdges(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const gx = [-1, 0, 1, -2, 0, 2, -1, 0, 1],
    gy = [1, 2, 1, 0, 0, 0, -1, -2, -1];
  const mag = new Float32Array(w * h);
  const pix = (x: number, y: number, c: number) => d[(y * w + x) * 4 + c] || 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let sx = 0,
        sy = 0,
        k = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const g =
            0.299 * pix(x + i, y + j, 0) +
            0.587 * pix(x + i, y + j, 1) +
            0.114 * pix(x + i, y + j, 2);
          sx += g * gx[k];
          sy += g * gy[k];
          k++;
        }
      mag[y * w + x] = Math.hypot(sx, sy);
    }
  }
  let sum = 0,
    cnt = 0;
  for (const v of mag) {
    if (v > 0) {
      sum += v;
      cnt++;
    }
  }
  const th = (cnt ? sum / cnt : 0) * 2.5;
  const seen = new Uint8Array(w * h),
    idx = (x: number, y: number) => y * w + x,
    inb = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
  const dets: { x1: number; y1: number; x2: number; y2: number; score: number; label: string }[] =
    [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const id = idx(x, y);
      if (seen[id] || mag[id] < th) continue;
      let minx = x,
        maxx = x,
        miny = y,
        maxy = y,
        peak = 0;
      const q: [number, number][] = [[x, y]];
      seen[id] = 1;
      while (q.length) {
        const [cx, cy] = q.pop()!;
        const m = mag[idx(cx, cy)];
        if (m > peak) peak = m;
        minx = Math.min(minx, cx);
        maxx = Math.max(maxx, cx);
        miny = Math.min(miny, cy);
        maxy = Math.max(maxy, cy);
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = cx + dx,
            ny = cy + dy;
          if (!inb(nx, ny)) continue;
          const nid = idx(nx, ny);
          if (!seen[nid] && mag[nid] >= th) {
            seen[nid] = 1;
            q.push([nx, ny]);
          }
        }
      }
      const ww = maxx - minx + 1,
        hh = maxy - miny + 1;
      const areaPx = ww * hh;
      if (areaPx > (w * h) * 0.0008) {
        dets.push({
          x1: minx,
          y1: miny,
          x2: maxx,
          y2: maxy,
          score: Math.min(0.95, peak / (th * 4)),
          label: 'scratch',
        });
      }
    }
  return dets.slice(0, 20);
}
