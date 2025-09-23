import { DetectionResult } from '@/types/domain';

/**
 * You can point MODEL_URL to any Hugging Face object-detection model you prefer.
 * Start with a general YOLOv8 endpoint; later, switch to a car-damage–specific model.
 */
const MODEL_URL = 'https://api-inference.huggingface.co/models/ultralytics/yolov8n';

export async function detectWithHF(
  imageBuffer: Buffer,
  dims: { width: number; height: number }
): Promise<DetectionResult> {
  const key = process.env.HF_API_KEY;
  if (!key) throw new Error('HF_API_KEY missing');

  const resp = await fetch(MODEL_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: imageBuffer
  });

  // Hugging Face often returns JSON; sometimes it can stream/return text.
  const text = await resp.text();

  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    // Non-JSON / unsupported -> no detections
    return { width: dims.width, height: dims.height, detections: [] };
  }

  // Normalize different possible formats
  const boxes = normalizePredictions(data);

  // Keep only labels that look like “damage”
  const DAMAGE_LABELS = ['scratch', 'dent', 'damage', 'crack', 'rust', 'paint', 'scuff', 'chip'];
  const filtered = boxes.filter(b => {
    const lbl = (b.label || '').toLowerCase();
    return DAMAGE_LABELS.some(d => lbl.includes(d));
  });

  if (!filtered.length) {
    return { width: dims.width, height: dims.height, detections: [] };
  }

  return {
    width: dims.width,
    height: dims.height,
    detections: filtered.map(b => ({
      label: mapToDomainLabel(b.label || ''),
      box: {
        x: clamp(b.x, 0, dims.width),
        y: clamp(b.y, 0, dims.height),
        w: clamp(b.width, 1, dims.width),
        h: clamp(b.height, 1, dims.height),
        confidence: typeof b.score === 'number' ? Math.max(0, Math.min(1, b.score)) : 0.6
      }
    }))
  };
}

function clamp(n: number, min: number, max: number) {
  if (Number.isNaN(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function mapToDomainLabel(lbl: string): 'scratch' | 'dent' | 'rust' | 'paint_peel' {
  const l = lbl.toLowerCase();
  if (l.includes('dent')) return 'dent';
  if (l.includes('rust')) return 'rust';
  if (l.includes('peel') || l.includes('paint')) return 'paint_peel';
  return 'scratch';
}

/**
 * Normalize various HF outputs to a common shape:
 *   [{ x, y, width, height, score, label }]
 */
function normalizePredictions(raw: any): Array<{ x:number;y:number;width:number;height:number;score:number;label?:string }> {
  // Case A: [{ box: {x,y,w,h or xmin,xmax,ymin,ymax}, score, label }]
  if (Array.isArray(raw) && raw.length && raw[0]?.box) {
    return raw.map((p: any) => ({
      x: p.box.x ?? p.box.xmin ?? 0,
      y: p.box.y ?? p.box.ymin ?? 0,
      width: p.box.w ?? (p.box.xmax && p.box.xmin ? p.box.xmax - p.box.xmin : 0),
      height: p.box.h ?? (p.box.ymax && p.box.ymin ? p.box.ymax - p.box.ymin : 0),
      score: p.score ?? p.confidence ?? 0.5,
      label: p.label ?? p.class
    }));
  }

  // Case B: [{ x,y,width,height,confidence,name }]
  if (Array.isArray(raw) && raw.length && raw[0]?.width && raw[0]?.height) {
    return raw.map((p: any) => ({
      x: p.x ?? p.xmin ?? 0,
      y: p.y ?? p.ymin ?? 0,
      width: p.width ?? (p.xmax && p.xmin ? p.xmax - p.xmin : 0),
      height: p.height ?? (p.ymax && p.ymin ? p.ymax - p.ymin : 0),
      score: p.confidence ?? p.score ?? 0.5,
      label: p.name ?? p.label ?? p.class
    }));
  }

  // Case C: { predictions: [...] }
  if (raw?.predictions && Array.isArray(raw.predictions)) {
    return raw.predictions.map((p: any) => ({
      x: p.x ?? p.xmin ?? 0,
      y: p.y ?? p.ymin ?? 0,
      width: p.width ?? (p.xmax && p.xmin ? p.xmax - p.xmin : 0),
      height: p.height ?? (p.ymax && p.ymin ? p.ymax - p.ymin : 0),
      score: p.confidence ?? p.score ?? 0.5,
      label: p.label ?? p.class ?? p.category
    }));
  }

  // Unknown -> empty
  return [];
}
