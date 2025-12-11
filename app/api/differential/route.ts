// app/api/differential/route.ts
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import OpenAI from "openai";
import type {
  ChatCompletionMessageParam,
  ChatCompletionContentPart,
} from "openai/resources/chat/completions";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

type Currency = "USD" | "CAD";

type Analysis = {
  id: string;
  city?: string | null;
  vehicle?: { make?: string; model?: string; year?: number; vin?: string | null };
  summary?: string;
  laborRate?: number;
  totals?: {
    subtotal?: number;
    estimatedTotal?: number;
    contingency?: number;
    laborUSD?: number;
    partsUSD?: number;
    paintUSD?: number;
  };
  lineItems?: Array<{
    part?: string;
    action?: string;
    severity?: string;
    laborHours?: number;
    partsCost?: number;
    lineTotal?: number;
    why?: string;
  }>;
  pricing?: { currency?: Currency };
  currency?: Currency;
  detections?: Array<{ component?: string; label?: string; damage?: string; type?: string; confidence?: number }>;
};

type DifferentialScenario = {
  id: string;
  title: string;
  probability: number; // 0..1
  lowUSD: number;
  highUSD: number;
  parts?: string[];
  laborHours?: number;
  notes?: string;
};

type Band = {
  minUSD: number;
  p10USD: number;
  p50USD: number;
  p90USD: number;
  maxUSD: number;
};

type ZeroPossible = null | { lowUSD: 0; highUSD: number; reason: string };

type ReqBody = { analysis: Analysis; currency?: Currency };

function ensureScenarios(raw: any): DifferentialScenario[] {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.scenarios)) {
    throw new Error("Malformed response: scenarios[] missing");
  }
  const out: DifferentialScenario[] = raw.scenarios.map((s: any, i: number) => {
    const id = String(s?.id ?? `s${i + 1}`).trim();
    const title = String(s?.title ?? "").trim();
    const probability = Number(s?.probability);
    const lowUSD = Number(s?.lowUSD);
    const highUSD = Number(s?.highUSD);
    if (!title || !Number.isFinite(probability) || !Number.isFinite(lowUSD) || !Number.isFinite(highUSD)) {
      throw new Error("Malformed scenario fields");
    }
    if (lowUSD > highUSD) throw new Error("lowUSD > highUSD");
    if (probability < 0 || probability > 1) throw new Error("probability out of range");
    return {
      id,
      title,
      probability,
      lowUSD,
      highUSD,
      parts: Array.isArray(s?.parts) ? s.parts.map((p: any) => String(p)) : undefined,
      laborHours: Number.isFinite(Number(s?.laborHours)) ? Number(s.laborHours) : undefined,
      notes: typeof s?.notes === "string" ? s.notes : undefined,
    };
  });
  return out;
}

/* ---------- helpers: probabilities, percentiles, caps ---------- */

function clamp(n: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, n)); }

function normalizeProbs<T extends { probability: number }>(arr: T[]): T[] {
  const sum = arr.reduce((t, s) => t + (s.probability || 0), 0);
  if (sum <= 0) return arr.map(s => ({ ...s, probability: 1 / arr.length }));
  return arr.map(s => ({ ...s, probability: s.probability / sum }));
}

function weightedPercentile(
  samples: Array<{ v: number; w: number }>,
  p: number
): number {
  if (!samples.length) return 0;
  const arr = samples.slice().sort((a,b)=>a.v-b.v);
  const total = arr.reduce((t,s)=>t+s.w, 0) || 1;
  let acc = 0;
  for (const s of arr) {
    acc += s.w;
    if (acc / total >= p) return s.v;
  }
  return arr[arr.length-1].v;
}

function bandFromScenarios(scenarios: DifferentialScenario[]): Band {
  // use midpoints to keep it simple & stable
  const mids = scenarios.map(s => ({ v: (s.lowUSD + s.highUSD) / 2, w: s.probability || 0 }));
  const lows = scenarios.map(s => ({ v: s.lowUSD, w: s.probability || 0 }));
  const highs = scenarios.map(s => ({ v: s.highUSD, w: s.probability || 0 }));

  const p10 = weightedPercentile(mids, 0.10);
  const p50 = weightedPercentile(mids, 0.50);
  const p90 = weightedPercentile(mids, 0.90);
  const min = Math.min(...lows.map(x=>x.v));
  const max = Math.max(...highs.map(x=>x.v));

  // light guardrails for absurd outliers (don’t let p90 exceed 1.6×p50 unless probs say so)
  const capP90 = Math.min(p90, p50 * 1.6);
  return {
    minUSD: Math.max(0, min),
    p10USD: Math.max(0, p10),
    p50USD: Math.max(0, p50),
    p90USD: Math.max(0, capP90),
    maxUSD: Math.max(0, max),
  };
}

function expectedValueUSD(scenarios: DifferentialScenario[]): number {
  return scenarios.reduce((t, s) => {
    const mid = (s.lowUSD + s.highUSD) / 2;
    return t + mid * (s.probability || 0);
  }, 0);
}

function looksLikeBenign(a: Analysis): boolean {
  const s = (a.summary || "").toLowerCase();
  const minorish =
    /check\s*engine|mil|sensor|o2|oxygen\s*sensor|maf|map|evap|gas\s*cap|loose\s*cap/.test(s);
  const nothingDetected =
    (a.lineItems?.length ?? 0) === 0 ||
    (a.lineItems || []).every(li => {
      const sev = (li.severity || "").toLowerCase();
      const part = (li.part || "").toLowerCase();
      return /minor|cosmetic|light/.test(sev) || /sensor/.test(part);
    });

  // If totals are zero-ish or summary hints sensor/benign, allow benign
  const tinyTotal = (a.totals?.estimatedTotal ?? a.totals?.subtotal ?? 0) <= 150;
  return minorish || (nothingDetected && tinyTotal);
}

function injectZeroScenarioIfNeeded(a: Analysis, scenarios: DifferentialScenario[]): {
  scenarios: DifferentialScenario[];
  zeroPossible: ZeroPossible;
} {
  if (!looksLikeBenign(a)) return { scenarios, zeroPossible: null };

  // Avoid duplicating if model already proposed a $0–$ range
  const already = scenarios.some(s => s.lowUSD === 0 && s.highUSD <= 50);
  if (already) return {
    scenarios,
    zeroPossible: { lowUSD: 0, highUSD: 50, reason: "Sensor/benign outcome possible" }
  };

  const benign: DifferentialScenario = {
    id: "benign_0",
    title: "Sensor/benign outcome",
    probability: 0.30,    // gets normalized later
    lowUSD: 0,
    highUSD: 40,
    notes: "Light on, car otherwise runs fine; loose cap/sensor.",
  };

  return {
    scenarios: [benign, ...scenarios],
    zeroPossible: { lowUSD: 0, highUSD: benign.highUSD, reason: "Sensor/benign outcome possible" }
  };
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ReqBody;
    if (!body?.analysis) {
      return Response.json({ ok: false, error: "analysis required" }, { status: 400 });
    }

    const a = body.analysis;
    const minimal = {
      id: a.id,
      city: a.city ?? null,
      vehicle: a.vehicle ?? {},
      summary: a.summary ?? "",
      laborRate: a.laborRate ?? null,
      totals: a.totals ?? {},
      lineItems: (a.lineItems ?? []).map((li) => ({
        part: li.part ?? "",
        action: li.action ?? "",
        severity: li.severity ?? "",
        laborHours: li.laborHours ?? null,
        partsCost: li.partsCost ?? null,
        lineTotal: li.lineTotal ?? null,
        why: li.why ?? "",
      })),
      detections: a.detections ?? [],
      videoCues: (a as any)?.prognosis?.videoCues ?? null, // <-- contexte vidéo
    };


        const systemPrompt =
      "You are an auto damage estimator. Given a single-photo (or video-based) analysis, enumerate **3–6 plausible differential causes**.\n" +
      "- Input: `analysis` may include `videoCues` from a multi-frame video (movement, wobble, smoke, etc.).\n" +
      "- Each scenario is an **alternative explanation** (not additive) and includes a total **USD cost range** for the job (parts + labor).\n" +
      "- Calibrate **probability** in [0,1] for each scenario; values **need not sum to 1**.\n" +
      "- Prefer realistic North American retail parts + flat-rate labor; no arbitrary numbers.\n" +
      "- If `analysis.videoCues.events` mentions a specific moving component (e.g., rear wheel wobbling, exhaust with heavy smoke, suspension corner bouncing), ALIGN your scenarios with those components and issues. Do **not** pivot to unrelated areas (e.g., exhaust failure when the cue is a wobbling wheel).\n" +
      "- If the context is essentially **dashboard / warning lights only** (no visible physical damage), restrict scenarios to ELECTRICAL / SENSOR / BATTERY / INSTRUMENT CLUSTER causes. You may include at most **one** low-probability scenario for an underlying system problem (engine / transmission / ABS etc.) with a wide, high cost range clearly labelled as such.\n" +
      "- If the context suggests a benign/sensor outcome (e.g., check-engine but car runs fine), include a **$0–$40** scenario labelled 'Sensor/benign outcome'.\n" +
      "- Avoid double-counting alternatives (repair vs replace for the same part are mutually exclusive).\n" +
      "- Keep titles concise (<= 60 chars).\n" +
      "Return **JSON only** with schema:\n" +
      "{ scenarios: [{ id, title, probability, lowUSD, highUSD, parts?, laborHours?, notes? }] }";


    const userParts: ChatCompletionContentPart[] = [
      { type: "text", text: "Produce differential scenarios in strict JSON using the schema above." },
      { type: "text", text: JSON.stringify(minimal) },
    ];

    const messages: ChatCompletionMessageParam[] = [
      { role: "system", content: systemPrompt },
      { role: "user", content: userParts },
    ];

const completion = await openai.chat.completions.create({
  model: "gpt-4o-mini",
  temperature: 0,
  top_p: 0,
  seed: 42,
  response_format: { type: "json_object" },
  messages,
});


    const content = completion.choices?.[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(content);
    let scenarios = ensureScenarios(parsed);

    // Light sanity caps (avoid single huge outliers dominating)
    scenarios = scenarios.map(s => {
      const low = clamp(s.lowUSD, 0, 100000);
      const high = clamp(s.highUSD, low, 100000);
      const p = clamp(s.probability, 0, 1);
      return { ...s, lowUSD: low, highUSD: high, probability: p };
    });

    // Ensure a $0–$40 option when plausible
    const { scenarios: withZero, zeroPossible } = injectZeroScenarioIfNeeded(a, scenarios);

    // Normalize probabilities
    const normalized = normalizeProbs(withZero);

    // 1) Full distribution band (including benign tail)
    const fullBand = bandFromScenarios(normalized);

    // 2) Headline band: ignore explicit benign/sensor tails (0–$50) when present
    const realisticForBand = normalized.filter((s) => {
      const isTinyZero = s.lowUSD === 0 && s.highUSD <= 50;
      const isBenignLabel = /benign|sensor/i.test(s.title || "");
      return !(isTinyZero || isBenignLabel);
    });

    const band = bandFromScenarios(realisticForBand.length ? realisticForBand : normalized);

    const evUSD = expectedValueUSD(normalized);

    return Response.json({
      ok: true,
      scenarios: normalized,    // backward compatible for your UI
      band,                     // headline "likely" band (ignores benign tail)
      fullBand,                 // full distribution band (optional consumer)
      evUSD,
      zeroPossible,             // { lowUSD:0, highUSD:… } or null
    });

  } catch (err: any) {
    const msg = typeof err?.message === "string" ? err.message : "Differential analysis failed";
    return Response.json({ ok: false, error: msg }, { status: 502 });
  }
}
