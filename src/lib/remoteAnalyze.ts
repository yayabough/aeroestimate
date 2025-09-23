// src/lib/remoteAnalyze.ts
export type AnalyzeResult = {
  message?: string;
  originalBase64: string; // raw (no data: prefix)
  det: {
    width: number;
    height: number;
    detections: Array<{ label: string; x1: number; y1: number; x2: number; y2: number; score?: number }>;
  };
  assessments: Array<{ kind: string; panel: string; severity: 'minor'|'moderate'|'severe'; areaCm2?: number; needsReplacement?: boolean; notes?: string }>;
  estimate: { city?: string; currency: string; parts: Array<{ item: string; cost: number }>; labor: number; total: number };
};

async function fileToBase64(file: File) {
  return new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

export async function remoteAnalyze(file: File, city?: string): Promise<AnalyzeResult> {
  const dataUrl = await fileToBase64(file);
  const raw = dataUrl.replace(/^data:image\/(png|jpeg);base64,/, '');

  const resp = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: raw, city })
  });

  const json = await resp.json();
  if (!resp.ok) {
    throw new Error(json?.error || `API ${resp.status}`);
  }
  return json as AnalyzeResult;
}
