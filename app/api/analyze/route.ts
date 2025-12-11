import OpenAI from "openai";
import crypto from "crypto";

/**
 * Next.js App Router API: Analyze a vehicle photo
 * - Strict visual analysis (no hidden parts)
 * - Normalizes parts to queryable labels
 * - **Phase-1**: parts pricing is **inferred only** (no market evidence fetched)
 * - Computes totals + risk prognosis + cost escalation if delayed
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* ───────────────────────────── Flags & limits ───────────────────────────── */
const TRACE = process.env.EVIDENCE_TRACE === "1";
const DEBUG = process.env.EVIDENCE_DEBUG === "1";
const LABOR_FROM_GPT = process.env.LABOR_FROM_GPT !== "0"; // ON by default

// Evidence collection is **fully disabled** in Phase-1:
const EVIDENCE_ENABLE = false;

// Keep LLM inference for parts pricing:
const INFER_PART_PRICES_VIA_GPT = process.env.INFER_PART_PRICES_VIA_GPT !== "0"; // ON by default

/** Max base64 length (≈6MiB image ≃ 8MiB base64) to protect memory */
const MAX_IMAGE_B64 = +(process.env.MAX_IMAGE_B64 || 8_400_000);

/* ───────────────────────── City pricing (fallback) ───────────────────────── */
const CITY_PRICING: Record<string, { laborRate: number }> = {
  montreal: { laborRate: 105 },
  brossard: { laborRate: 105 },
  toronto: { laborRate: 120 },
  "new york": { laborRate: 150 },
  "san francisco": { laborRate: 165 },
  washington: { laborRate: 145 },
};

/* ───────────────────────── CAD region + FX (simple) ─────────────────────── */
const CAD_CITIES = new Set([
  "montreal","brossard","toronto","ottawa","vancouver","calgary","edmonton",
  "quebec","laval","gatineau","winnipeg","mississauga","brampton","hamilton","longueuil",
]);
const USD_TO_CAD = 1.35;

/* ─────────────────── Evidence allow-list (unused in Phase-1) ────────────── */
const EVIDENCE_ALLOWED =
  /(?:rockauto\.com|partsavatar\.ca|canadiantire\.ca|autozone\.com|napacanada\.com|napaonline\.com|tirerack\.com)/i;

/* ───────────────────────────────── Types ────────────────────────────────── */
type LineItem = {
  part: string;
  action: string;
  severity?: "Minor" | "Moderate" | "Major";
  laborHours?: number;
  partsCost?: number;
  paintUSD?: number;
  lineTotal?: number;
  why?: string;
  partsExplain?: string;
};


type Analysis = {
  id: string;
  summary: string;
  city?: string | null;
  laborRate: number;
  lineItems: LineItem[];
  totals: {
    laborUSD: number;
    partsUSD: number;
    paintUSD: number;
    subtotal: number;
    contingency: number;
    estimatedTotal: number;
  };
};

type ErrorResp   = { ok: false; analysisError: string; diag?: any };
type SuccessResp = { ok: true;  analysis: Analysis; env?: { OPENAI_API_KEY_present?: boolean } };
type ApiResp = SuccessResp | ErrorResp;

type Body = {
  imageBase64?: string;
  mimeType?: string | null;
  city?: string | null;
  make?: string;
  model?: string;
  year?: number;
  vin?: string | null;
  userNote?: string | null;
  userContext?: any;
  locale?: string | null;
};

/* ─────────────────────────── New category types ─────────────────────────── */
type IssueCategory =
  | "tire" | "brakes" | "steering" | "glass"
  | "lighting" | "suspension" | "powertrain"
  | "body" | "trim" | "exhaust" | "wheel" | "mirror"
  | "unknown" | "default";

/* Off-category vocabulary filters for risk notes */
const BAN_BY_CATEGORY: Record<IssueCategory, RegExp[]> = {
  body: [
    /\b(frame|subframe|alignment|suspension|bearing|drivetrain|component fatigue|steering|tie[-\s]?rod|control arm)\b/gi,
  ],
  unknown: [],
  tire: [],
  brakes: [],
  steering: [],
  glass: [],
  lighting: [],
  suspension: [],
  powertrain: [],
  trim: [],
  exhaust: [],
  wheel: [],
  mirror: [],
  default: [],
};

/* ───────────────────────────────── Utils ────────────────────────────────── */
const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const makeId = () => `est_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const a = sorted[base], b = sorted[base + 1] ?? a;
  return a + (b - a) * (rest || 0);
}

/* ───────────────────────────────── Cache ───────────────────────────────── */
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_MAX = +(process.env.ANALYZE_CACHE_MAX || 300);
const CACHE = new Map<string, { ts: number; resp: ApiResp }>();

function cacheKey(v: { imageBase64: string; city: string|null; make: string; model: string; year: number; vin?: string|null; promptVer: string }) {
  const h = crypto.createHash("sha256");
  h.update(v.imageBase64); h.update("|"); h.update(v.city || ""); h.update("|");
  h.update(v.make); h.update("|"); h.update(v.model); h.update("|");
  h.update(String(v.year)); h.update("|"); h.update(v.vin || ""); h.update("|");
  h.update(v.promptVer);
  return h.digest("hex");
}
function cacheSetLRU(k: string, resp: ApiResp) {
  const now = Date.now();
  if (CACHE.size >= CACHE_MAX) {
    let oldestK = ""; let oldestTs = Infinity;
    for (const [key, v] of CACHE.entries()) {
      if (v.ts < oldestTs) { oldestTs = v.ts; oldestK = key; }
    }
    if (oldestK) CACHE.delete(oldestK);
  }
  CACHE.set(k, { ts: now, resp });
}

/* ─────────────────────────── Part normalization ─────────────────────────── */
type NormPart = {
  label: string;
  category: "glass"|"lighting"|"body"|"tire"|"wheel"|"mirror"|"trim"|"powertrain"|"exhaust"|"brakes"|"suspension"|"unknown";
  query: string;
};

async function normalizePartsWithLLM(
  client: OpenAI,
  vehicle: { make?: string; model?: string; year?: number },
  observed: string[],
  imagesPayload: any[],
  context?: any
): Promise<NormPart[]> {
  const sys = [
    "You normalize car parts for price lookups based on the PHOTO and rough text.",
    "Return JSON { parts: Array<{label, category, query}> }.",
    "Rules:",
    "- Use only components plausibly visible in the photo.",
    "- label: concise generic name; category from {glass|lighting|body|tire|wheel|mirror|trim|powertrain|exhaust|brakes|suspension|unknown}.",
    "- query: short search string combining vehicle + part; output at most 6 items; safety-critical first.",
    "- Do NOT hallucinate hidden parts.",
  ].join(" ");

  const payloadText = JSON.stringify({ vehicle, observed, context }, null, 2);
  const messages: any[] = [
    { role: "system", content: sys },
    { role: "user", content: [{ type: "text", text: payloadText }, ...imagesPayload] }
  ];

  try {
   const chat = await client.chat.completions.create({
  model: "gpt-4o",
  messages,
  response_format: { type: "json_object" },
  temperature: 0,
  top_p: 0,
  seed: 42,
  max_tokens: 500,
});


    let parsed: any = {};
    try { parsed = JSON.parse(chat.choices?.[0]?.message?.content || "{}"); } catch {}
    const arr = Array.isArray(parsed?.parts) ? parsed.parts : [];
    const uniq: Record<string, NormPart> = {};
    for (const it of arr) {
      const label = String(it?.label || "").trim();
      if (!label) continue;
      const category = (it?.category || "unknown") as NormPart["category"];
      const q = String(it?.query || label).trim();
      uniq[label.toLowerCase()] = { label, category, query: q };
    }
    const list = Object.values(uniq).slice(0, 6);
    if (TRACE) console.log("[EVIDENCE_TRACE] normParts=%s", JSON.stringify(list));
    return list;
  } catch (e) {
    if (TRACE) console.log("[EVIDENCE_TRACE] normParts error: %s", (e as any)?.message || String(e));
    return [];
  }
}

/* ───────────────────────── Actionability booster ───────────────────────── */
async function boostActionability(
  client: OpenAI,
  vehicle: { make?: string; model?: string; year?: number },
  prior: { summary?: string; detections?: any[]; lineItems?: LineItem[] },
  imagesPayload: any[]
): Promise<LineItem[]> {
  const sys = [
    "Second-opinion checker. Using the PHOTO, if any plausible actionable issue exists",
    "(e.g., tire sidewall damage, windshield crack touching edge, fluid leak, broken light),",
    "produce at least ONE concrete line item with {part, action, laborHours} and short justification.",
    "Prefer safety-critical items. If none, return an empty list.",
    "Line items must be about inspecting or repairing damaged parts, NOT generic safety advice.",
    "Do NOT output items like 'properly support vehicle with jack stands' or 'secure vehicle better'.",
    "Return JSON { items: Array<{part:string, action:string, laborHours:number}> }"
  ].join(" ");


  const user = JSON.stringify({
    vehicle,
    priorSummary: prior.summary,
    priorDetectionsCount: prior.detections?.length || 0,
    priorLineItems: (prior.lineItems || []).map(x => ({ part: x.part, action: x.action }))
  });

  try {
  const chat = await client.chat.completions.create({
  model: "gpt-4o",
  messages: [
    { role: "system", content: sys },
    { role: "user", content: [{ type: "text", text: user }, ...imagesPayload] as any },
  ],
  response_format: { type: "json_object" },
  temperature: 0,
  top_p: 0,
  seed: 42,
  max_tokens: 300,
});

    const obj = JSON.parse(chat.choices?.[0]?.message?.content || "{}");
    const arr = Array.isArray(obj?.items) ? obj.items : [];
    const out: LineItem[] = [];
    for (const it of arr) {
      const p = String(it?.part || "").trim();
      const a = String(it?.action || "").trim();
      const h = Number(it?.laborHours);
      if (p && a && isFinite(h)) out.push({ part: p, action: a, laborHours: Math.max(0, Math.min(6, h)) });
    }
    if (TRACE) console.log("[EVIDENCE_TRACE] booster items=%s", JSON.stringify(out));
    return out.slice(0, 3);
  } catch (e) {
    if (TRACE) console.log("[EVIDENCE_TRACE] booster error=%s", (e as any)?.message || String(e));
    return [];
  }
}

/* ────────────── LLM fallback for per-part pricing (p10/median/p90) ────────────── */
async function inferPartPricesViaGPT(
  client: OpenAI,
  vehicle: { make?: string; model?: string; year?: number },
  parts: NormPart[],
  currency: "USD" | "CAD"
): Promise<Array<{ part: string; p10: number; median: number; p90: number }>> {
  if (!parts.length) return [];
  const sys = [
    "You estimate typical North American RETAIL part prices (not labor) for the listed components.",
    "Return STRICT JSON: { items: [ { part, p10, median, p90 }... ] } with amounts in the requested currency.",
    "Ranges should be plausible for aftermarket/OE-equivalent retail, not dealer labor."
  ].join(" ");

  const user = JSON.stringify({
    vehicle,
    currency,
    parts: parts.map(p => ({ label: p.label, category: p.category }))
  });

  try {
   const chat = await client.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "system", content: sys }, { role: "user", content: user }],
  response_format: { type: "json_object" },
  temperature: 0,
  top_p: 0,
  seed: 42,
  max_tokens: 600,
});

    const obj = JSON.parse(chat.choices?.[0]?.message?.content || "{}");
    const arr = Array.isArray(obj?.items) ? obj.items : [];
    const out: Array<{ part: string; p10: number; median: number; p90: number }> = [];
    for (const it of arr) {
      const part = String(it?.part || "").trim();
      const p10 = Math.max(0, Number(it?.p10) || 0);
      const median = Math.max(0, Number(it?.median) || 0);
      const p90 = Math.max(0, Number(it?.p90) || 0);
      if (part && isFinite(p10) && isFinite(median) && isFinite(p90)) {
        out.push({ part, p10, median, p90 });
      }
    }
    return out;
  } catch (e) {
    if (TRACE) console.log("[EVIDENCE_TRACE] inferPartPricesViaGPT error: %s", (e as any)?.message || String(e));
    return [];
  }
}

/* ---------- Severity growth model + helpers (monotone, computed) ---------- */
const HORIZON_WEEKS = { h24: 1/7, d7: 1, d30: 4.3, m3: 13, m6: 26, y1: 52 } as const;
const H_ORDER: Array<keyof typeof HORIZON_WEEKS> = ["h24","d7","d30","m3","m6","y1"];

function clamp01(n: any) { const v = Number(n); return isFinite(v) ? Math.max(0, Math.min(1, v)) : 0; }

/** Simple growth from current severity s0 */
function growSeverityCurve(s0: number) {
  const k = s0 >= 0.7 ? 0.10 : s0 >= 0.4 ? 0.06 : 0.04;
  const calc = (weeks: number) => clamp01(1 - (1 - s0) * Math.exp(-k * weeks));
  return {
    h24: calc(HORIZON_WEEKS.h24),
    d7:  calc(HORIZON_WEEKS.d7),
    d30: calc(HORIZON_WEEKS.d30),
    m3:  calc(HORIZON_WEEKS.m3),
    m6:  calc(HORIZON_WEEKS.m6),
    y1:  calc(HORIZON_WEEKS.y1),
  };
}

/** Force non-decreasing severity across time */
function enforceMonotone(fromNow: number, byH: Partial<Record<keyof typeof HORIZON_WEEKS, number>>) {
  let prev = clamp01(fromNow);
  const out: Record<keyof typeof HORIZON_WEEKS, number> = {} as any;
  for (const k of H_ORDER) {
    const v = byH[k] != null ? clamp01(byH[k]) : prev;
    out[k] = prev = Math.max(prev, v);
  }
  return out;
}

/* ───────────────────── Risk prognosis (timeline) ───────────────────── */

// Clean/sanitize risk notes
function cleanRiskNote(s: string): string {
  return (s || "")
    .replace(/^\s*(?:[•·\-–—]\s*|(?:\(?\d{1,2}\)?|[A-Za-z])(?:[.)]|[:\-–—]))\s*/u, "")
    .replace(/\b(?:differential|diagnostic|anticipated)\s*:\s*/iu, "")
    .trim();
}

function filterNoteByCategory(note: string, cat: IssueCategory) {
  let s = note || "";
  for (const re of BAN_BY_CATEGORY[cat] || []) s = s.replace(re, "").replace(/\s{2,}/g, " ").trim();
  return cleanRiskNote(s);
}

async function prognosisFromDetectionsViaGPT(
  client: OpenAI,
  vehicle: { make?: string; model?: string; year?: number },
  detections: any[],
  lineItems: LineItem[],
  category: IssueCategory = "unknown"
): Promise<{
  severityScore: number;
  drivable: boolean;
  recommendedAction: string;
  riskByHorizon: { h24: string; d7: string; d30: string; m3?: string; m6?: string; y1?: string };
  severityByHorizon: { h24: number; d7: number; d30: number; m3: number; m6: number; y1: number };
  drivableByHorizon: { h24: boolean; d7: boolean; d30: boolean; m3: boolean; m6: boolean; y1: boolean };
}> {
  const sys = [
    "You estimate risk from VISIBLE evidence only.",
    "Return strict JSON: {severityScore, drivable, recommendedAction, riskByHorizon:{...}, severityByHorizon:{...}}",
    "Rules:",
    "- Use only effects that plausibly flow from the VISIBLE parts.",
    "- Severity must be non-decreasing with time.",
    "- Be conservative for tires/brakes/steering/glass edge.",
    "- If category is 'body' (paint/corrosion/panels), DO NOT mention suspension, frame alignment, wheel bearings, or drivetrain.",
    "- For 'body', drivable remains true unless latch/hinge integrity is compromised."
  ].join(" ");

  const user = JSON.stringify({
    vehicle,
    category,
    detections: (detections || []).slice(0, 12),
    lineItems: (lineItems || []).slice(0, 12).map(x => ({ part: x.part, severity: x.severity, action: x.action }))
  });

  const NO_DRIVE_THRESHOLD = 0.72;

  try {
   const chat = await client.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "system", content: sys }, { role: "user", content: user }],
  response_format: { type: "json_object" },
  temperature: 0,
  top_p: 0,
  seed: 42,
  max_tokens: 420,
});


    const obj = JSON.parse(chat.choices?.[0]?.message?.content || "{}");
    let now = clamp01(obj?.severityScore);
    const grow = growSeverityCurve(now);

    const mergedRaw: Partial<Record<keyof typeof HORIZON_WEEKS, number>> = {
      h24: obj?.severityByHorizon?.h24, d7: obj?.severityByHorizon?.d7, d30: obj?.severityByHorizon?.d30,
      m3:  obj?.severityByHorizon?.m3,  m6: obj?.severityByHorizon?.m6, y1: obj?.severityByHorizon?.y1
    };
    let merged = enforceMonotone(now, {
      h24: mergedRaw.h24 ?? grow.h24,
      d7:  mergedRaw.d7  ?? grow.d7,
      d30: mergedRaw.d30 ?? grow.d30,
      m3:  mergedRaw.m3  ?? grow.m3,
      m6:  mergedRaw.m6  ?? grow.m6,
      y1:  mergedRaw.y1  ?? grow.y1,
    });

    // Risk notes, filtered by category
    const rawRbh = {
      h24: cleanRiskNote(String(obj?.riskByHorizon?.h24 || "")),
      d7:  cleanRiskNote(String(obj?.riskByHorizon?.d7  || "")),
      d30: cleanRiskNote(String(obj?.riskByHorizon?.d30 || "")),
      m3:  cleanRiskNote(String(obj?.riskByHorizon?.m3  || "")),
      m6:  cleanRiskNote(String(obj?.riskByHorizon?.m6  || "")),
      y1:  cleanRiskNote(String(obj?.riskByHorizon?.y1  || "")),
    } as const;

    const rbh = {
      h24: filterNoteByCategory(rawRbh.h24, category),
      d7:  filterNoteByCategory(rawRbh.d7, category),
      d30: filterNoteByCategory(rawRbh.d30, category),
      m3:  filterNoteByCategory(rawRbh.m3, category),
      m6:  filterNoteByCategory(rawRbh.m6, category),
      y1:  filterNoteByCategory(rawRbh.y1, category),
    };

    // Damp unrealistic "body" severity when notes look cosmetic
    const notesAll = Object.values(rbh).join(" ");
    if (category === "body" && now > 0.7 && /\b(cosmetic|paint|surface|minor)\b/i.test(notesAll)) {
      now = 0.45;
      const grow2 = growSeverityCurve(now);
      merged = enforceMonotone(now, {
        h24: mergedRaw.h24 ?? grow2.h24,
        d7:  mergedRaw.d7  ?? grow2.d7,
        d30: mergedRaw.d30 ?? grow2.d30,
        m3:  mergedRaw.m3  ?? grow2.m3,
        m6:  mergedRaw.m6  ?? grow2.m6,
        y1:  mergedRaw.y1  ?? grow2.y1,
      });
    }

    // Category-aware drivability: for 'body', keep driveable unless latch/hinge hinted
    const latchHint = JSON.stringify({ detections, lineItems }).toLowerCase().includes("latch");
    const drv: Record<keyof typeof HORIZON_WEEKS, boolean> = {
      h24: category === "body" && !latchHint ? true       : merged.h24 < NO_DRIVE_THRESHOLD,
      d7:  category === "body" && !latchHint ? true       : merged.d7  < NO_DRIVE_THRESHOLD,
      d30: category === "body" && !latchHint ? true       : merged.d30 < NO_DRIVE_THRESHOLD,
      m3:  category === "body" && !latchHint ? true       : merged.m3  < NO_DRIVE_THRESHOLD,
      m6:  category === "body" && !latchHint ? true       : merged.m6  < NO_DRIVE_THRESHOLD,
      y1:  category === "body" && !latchHint ? true       : merged.y1  < NO_DRIVE_THRESHOLD,
    };

    return {
      severityScore: now,
      drivable: drv.h24,
      recommendedAction: String(obj?.recommendedAction || "Monitor and plan repair.").slice(0, 140),
      riskByHorizon: rbh,
      severityByHorizon: merged,
      drivableByHorizon: drv,
    };
  } catch (e) {
    const now = 0.25;
    const grow = growSeverityCurve(now);
    const drv = Object.fromEntries(H_ORDER.map(k => [k, grow[k] < 0.72])) as any;
    return {
      severityScore: now,
      drivable: true,
      recommendedAction: "",
      riskByHorizon: { h24: "", d7: "", d30: "", m3: "", m6: "", y1: "" },
      severityByHorizon: grow,
      drivableByHorizon: drv,
    };
  }
}

/* ---------- Differential problems (one-liners per horizon) ---------- */
async function differentialOneLinersViaGPT(
  client: OpenAI,
  vehicle: { make?: string; model?: string; year?: number },
  detections: any[],
  lineItems: LineItem[],
): Promise<Partial<Record<"h24"|"d7"|"d30"|"m3"|"m6"|"y1", string>>> {
  const sys = [
    "From the visible issue only, list plausible downstream differential problems by time horizon.",
    "Return strict JSON {h24,d7,d30,m3,m6,y1} with SHORT one-liners, <= 12 words.",
    "Style: 'possible: leak, overheating, vibration, bearing wear' (comma-separated).",
    "No hidden/invisible systems unless directly implied by the photo or items."
  ].join(" ");
  const user = JSON.stringify({ vehicle, detections, lineItems: lineItems.map(l=>({part:l.part, action:l.action})) });

  try {
   const chat = await client.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "system", content: sys }, { role: "user", content: user }],
  response_format: { type: "json_object" },
  temperature: 0,
  top_p: 0,
  seed: 42,
  max_tokens: 250,
});

    const obj = JSON.parse(chat.choices?.[0]?.message?.content || "{}");
    const pick = (k: string) => (obj?.[k] ? String(obj[k]) : "");
    return { h24: pick("h24"), d7: pick("d7"), d30: pick("d30"), m3: pick("m3"), m6: pick("m6"), y1: pick("y1") };
  } catch {
    return {};
  }
}

/* ───── Calibrate numeric severity + drivable from differential risks ───── */
async function calibrateSeverityFromDiffsViaGPT(
  client: OpenAI,
  vehicle: { make?: string; model?: string; year?: number },
  detections: any[],
  lineItems: LineItem[],
  riskByHorizon: { h24?: string; d7?: string; d30?: string; m3?: string; m6?: string; y1?: string }
): Promise<{
  severityNow: number;
  severityByHorizon: Partial<Record<keyof typeof HORIZON_WEEKS, number>>;
  drivableByHorizon?: Partial<Record<keyof typeof HORIZON_WEEKS, boolean>>;
}> {
  const sys = [
    "Calibrate numeric probabilities from VISIBLE cues + differential risks.",
    "Return STRICT JSON: { severityNow:0..1, severityByHorizon:{h24,d7,d30,m3,m6,y1}, drivableByHorizon:{...} }.",
    "Rules:",
    "- Base only on visible evidence (e.g., tire sidewall damage, glass edge crack).",
    "- Consider time horizons from risk notes; severity must be NON-DECREASING with time.",
    "- Tire/brake/steering/glass-edge are safety-critical: be conservative.",
    "- Drivable means 'reasonable to drive short distances' for that horizon.",
  ].join(" ");
  const user = JSON.stringify({
    vehicle,
    detections: (detections || []).slice(0, 12),
    lineItems: (lineItems || []).slice(0, 12).map(x => ({ part: x.part, action: x.action, severity: x.severity, laborHours: x.laborHours })),
    riskByHorizon
  });

  try {
   const chat = await client.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "system", content: sys }, { role: "user", content: user }],
  response_format: { type: "json_object" },
  temperature: 0,
  top_p: 0,
  seed: 42,
  max_tokens: 350,
});


    const obj = JSON.parse(chat.choices?.[0]?.message?.content || "{}");
    const sevNow = clamp01(obj?.severityNow);
    const raw = (obj?.severityByHorizon || {}) as any;
    const merged = enforceMonotone(sevNow, {
      h24: raw.h24, d7: raw.d7, d30: raw.d30, m3: raw.m3, m6: raw.m6, y1: raw.y1
    });
    const drv = obj?.drivableByHorizon || undefined;
    return { severityNow: sevNow, severityByHorizon: merged, drivableByHorizon: drv };
  } catch {
    return { severityNow: 0, severityByHorizon: {} };
  }
}

/* ───────────────────────── Dominant category helper ─────────────────────── */
function pickDominantCategory(parts: NormPart[]): IssueCategory {
  if (!parts?.length) return "unknown";
  const safetyOrder: IssueCategory[] = ["tire","brakes","steering","glass","lighting","suspension"];
  const firstSafety = parts.find(p => safetyOrder.includes(p.category as any));
  if (firstSafety) return firstSafety.category as any;

  const counts = new Map<string, number>();
  for (const p of parts) counts.set(p.category, (counts.get(p.category) || 0) + 1);
  let best: string = "unknown"; let bestN = 0;
  for (const [k, v] of counts.entries()) if (v > bestN) { best = k; bestN = v; }
  return (best as IssueCategory) || "unknown";
}

/* ───────────────────────────────── Handler ───────────────────────────────── */
export async function POST(req: Request) {
  let parsed: Body = {};
  try { parsed = (await req.json().catch(() => ({}))) as Body; } catch {}

  const {
    imageBase64,
    mimeType = "image/jpeg",
    city = null,
    make,
    model,
    year,
    vin,
    userNote = null,
    userContext = null,
    locale = null
  } = parsed ?? {};

  if (!imageBase64 || imageBase64.length < 50) {
    return json(400, { ok: false, analysisError: "imageBase64 is required (base64 string >= 50 chars)" } satisfies ApiResp);
  }
  if (imageBase64.length > MAX_IMAGE_B64) {
    return json(413, { ok: false, analysisError: `imageBase64 too large (> ${MAX_IMAGE_B64} chars)` } satisfies ApiResp);
  }
  if (!make || !model || !year) {
    return json(400, { ok: false, analysisError: "Missing Make/Model/Year" } satisfies ApiResp);
  }

  // cache version bump (forces fresh calibrated + category-aware behaviour)
  const keyVer = "v23-inferred-only-no-evidence";
  const ck = cacheKey({ imageBase64, city, make, model, year, vin, promptVer: keyVer });
  const hit = CACHE.get(ck);
  const now = Date.now();
  if (hit && now - hit.ts < CACHE_TTL_MS) return json(200, hit.resp);

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey || apiKey.length <= 10) {
    const resp: ApiResp = { ok: false, analysisError: "Missing OPENAI_API_KEY on server", diag: { OPENAI_API_KEY_present: false } };
    cacheSetLRU(ck, resp);
    return json(200, resp);
  }

  const acceptLang = req.headers.get("accept-language") || "";
  const likelyCA = /(fr-CA|en-CA)/i.test(acceptLang);
  const isCAD = city ? CAD_CITIES.has(city.toLowerCase().trim()) : likelyCA;
  const currency = (isCAD ? "CAD" : "USD") as "CAD"|"USD";
  const fx = isCAD ? USD_TO_CAD : 1;

  const client = new OpenAI({ apiKey, defaultHeaders: { "OpenAI-Beta": "keys=v1" } });
  const dataUrl = `data:${mimeType};base64,${imageBase64}`;

  /* ───────── PASS 1: strict visual analysis ───────── */
  const visualSystem = [
    // RÔLE
    "You are an automotive DAMAGE ESTIMATOR for insurance/body shops.",
    "Your job is to estimate DAMAGE ALREADY DONE to the vehicle and what must be inspected / repaired / replaced.",

    // STRICT VISUEL
    "STRICT VISUAL MODE: only use what is visible in the photo or explicitly described in userContext/videoContext.",
    "Assume the incident that caused the damage has ALREADY HAPPENED (e.g. car fell off a ramp, hit a curb, etc.).",

    // CE QUE TU NE DOIS PAS FAIRE
    "Do NOT output generic safety or usage advice as line items.",
    "Do NOT create line items like 'properly support vehicle with jack stands', 'use jack stands', 'secure the vehicle better', etc.",
    "Line items must always be about INSPECTING / REPAIRING / REPLACING damaged or suspect vehicle components (rocker / pinch weld, body, suspension, wheel, tire, glass, exhaust, underbody, etc.).",

    // CONTEXTE D’IMPACT
    "If a ramp, jack, curb or other object appears to have contacted the vehicle,",
    "focus on the resulting damage or likely deformation at that contact area.",
    "Example: 'right rocker panel / jacking point likely bent from ramp impact; inspect and straighten' is GOOD.",
    "'properly support vehicle with jack stands' is BAD and must NOT appear.",

    // VIDEO CONTEXT
    "If userContext.source === 'video' and userContext.videoContext is present,",
    "use it only to decide which system is affected (wheel / brakes / suspension vs engine, etc.),",
    "but keep detections and lineItems consistent with what can be seen in the current frame.",

    // FORMAT DE SORTIE
    "Return STRICT JSON with:",
    "{",
    '  "summary": string,',
    '  "detections": [...],',
    '  "recommendations": [...],',
    '  "lineItems": [',
    '    { "part": string, "action": string, "laborHours"?: number, "partsCost"?: number, "severity"?: "Minor" | "Moderate" | "Major" }',
    "  ],",
    '  "notes": string[],',
    '  "impactContext"?: {',
    '    "primaryImpactObject"?: string,   // e.g. "metal ramp", "curb", "another vehicle"',
    '    "primaryImpactArea"?: string,     // e.g. "right rocker / jacking point", "rear wheel / suspension"',
    '    "notes"?: string                  // short explanation of how this object likely caused the damage',
    "  }",
    "}",
    "Detections should include simple metrics (lengthPct, areaPct, touchesEdge, inDriverLOS, depthCue, severityCue).",
    "Recommendations are sorted from minimal to most invasive.",
    "Always stay consistent with visible evidence.",
  ].join(" ");



  const visualUser = [
    `Vehicle: ${year} ${make} ${model}${vin ? ` (VIN ${vin})` : ""}`,
    "Task: strict visual assessment.",
    "Identify components, subtype of damage, measurement-like metrics, and safety risks.",
    "For tire/glass, indicate edge contact and drivable risk.",
    userNote ? `User note: ${userNote}` : "",
    userContext ? `Context: ${JSON.stringify(userContext)}` : ""
  ].filter(Boolean).join("\n");

  const imagesPayload: any[] = [{ type: "image_url", image_url: { url: dataUrl } }];

  let raw = "{}";
  try {
    const chat = await client.chat.completions.create({
  model: "gpt-4o",
  messages: [
    { role: "system", content: visualSystem },
    { role: "user", content: [{ type: "text", text: visualUser }, ...imagesPayload] as any },
  ],
  response_format: { type: "json_object" },
  temperature: 0,
  top_p: 0,
  seed: 42,
  max_tokens: 1100,
});

    raw = chat.choices?.[0]?.message?.content?.trim() || "{}";
  } catch (err: any) {
    const resp: ApiResp = { ok: false, analysisError: err?.message || String(err), diag: { where: "openai:visual" } };
    cacheSetLRU(ck, resp);
    return json(200, resp);
  }

  let detObj: any = {};
  try { detObj = JSON.parse(raw); } catch {}
  let detections = Array.isArray(detObj.detections) ? detObj.detections : [];
  let recommendations = Array.isArray(detObj.recommendations) ? detObj.recommendations : [];
  const notes = Array.isArray(detObj.notes) ? detObj.notes : [];
  let summaryText = String(detObj.summary || "Preliminary visual report.");
  const impactContext = detObj.impactContext || null;


  /* ───────── Build line items ───────── */
  let baseItems: LineItem[] = Array.isArray(detObj.lineItems) ? detObj.lineItems.map((x:any) => ({
    part: String(x.part || "Task"),
    action: String(x.action || "Inspect"),
    severity: (["Minor","Moderate","Major"].includes(String(x.severity)) ? String(x.severity) : undefined) as any,
    laborHours: isFinite(+x.laborHours) ? +x.laborHours : undefined,
    partsCost: isFinite(+x.partsCost) ? +x.partsCost : undefined,
  })) : [];

  // Drop generic safety-only items (jack stands, "properly support vehicle", etc.)
  baseItems = baseItems.filter((li) => {
    const part = (li.part || "").toLowerCase();
    const action = (li.action || "").toLowerCase();

    const safetyOnly =
      /jack stand|jackstands|properly support|support vehicle|secure vehicle|use jack stands/.test(action) ||
      /jack stand|vehicle support/.test(part);

    // On garde seulement si l'action ressemble à une vraie opération de réparation / inspection
    const mentionsRepair =
      /repair|replace|inspect|check|alignment|straighten|bend|deformation|damage|crack|dent/.test(action);

    return safetyOnly ? mentionsRepair : true;
  });


  const vague = baseItems.length === 0 || baseItems.every(li => !li.laborHours && /^task|inspect/i.test(li.part));
  if (vague) {
    const boosted = await boostActionability(
      client,
      { make, model, year },
      { summary: summaryText, detections, lineItems: baseItems },
      imagesPayload
    );
    if (boosted.length) {
      baseItems = boosted;
      if (!summaryText || /no actionable/i.test(summaryText)) {
        summaryText = "Possible actionable issue detected on second pass; see line items.";
      }
    }
  }

  const visibleSet = new Set<string>(
    (Array.isArray(detections) ? detections : [])
      .map((d:any)=> String(d.component || d.label || "").toLowerCase().trim())
      .filter(Boolean)
  );
  let filtered = baseItems.filter(li => {
    if (visibleSet.size === 0) return true;
    const p = norm(li.part || "");
    for (const v of visibleSet) { const nv = norm(v); if (p.includes(nv) || nv.includes(p)) return true; }
    return false;
  });
  if (!filtered.length) filtered = baseItems;
  baseItems = filtered;

  const missingDetInfo =
    !Array.isArray(detections) || detections.length === 0 ||
    detections.every((d:any) => !d?.type && !d?.metrics && !d?.risk);

  if (missingDetInfo && baseItems.length) {
    const seedLi = [...baseItems].sort((a,b)=> (b?.laborHours||0)-(a?.laborHours||0))[0];
    detections = [{
      component: seedLi.part,
      label: seedLi.part,
      type: "issue",
      severity: seedLi.severity || "Moderate",
      metrics: { depthCue: "unknown" },
      risk: { drive_safe: true },
      confidence: 0.4,
    }];
  }

  /* ───────── Normalize parts ───────── */
  const observedParts = [
    ...baseItems.map(li => `${li.part}`),
    ...detections.map((d:any)=> `${d.component||""} ${d.type||""}`)
  ].map(s=>s.trim()).filter(Boolean);

  if (TRACE) console.log("[EVIDENCE_TRACE] observedParts=%s", JSON.stringify(observedParts));

  const normParts = await normalizePartsWithLLM(
    client,
    { make, model, year },
    observedParts,
    imagesPayload,
    { userNote, userContext, locale }
  );

  const dominantCategory: IssueCategory = pickDominantCategory(normParts);

  /* ───────── Pricing: **inferred only** ───────── */
  let pricing: {
    method: "inferred-llm";
    currency: "USD" | "CAD";
    comps: Array<{ part: string; median: number; p10: number; p90: number; count: 0; samples: [] }>;
    note: string;
  } = { method: "inferred-llm", currency: "USD", comps: [], note: "Parts pricing inferred from typical NA retail." };

  if (INFER_PART_PRICES_VIA_GPT) {
    const inferred = await inferPartPricesViaGPT(client, { make, model, year }, normParts, "USD");
    pricing.comps = inferred.map(x => ({
      part: x.part,
      median: Math.round(x.median),
      p10: Math.round(x.p10),
      p90: Math.round(x.p90),
      count: 0,
      samples: [],
    })) as any;
  }

  (pricing as any).currency = currency;
  pricing.comps = pricing.comps.map(c => ({
    ...c,
    median: Math.round(c.median * fx),
    p10: Math.round(c.p10 * fx),
    p90: Math.round(c.p90 * fx),
    samples: [] as any
  }));

  const compMapNumber = new Map(
    pricing.comps
      .filter(c => (c?.median || 0) > 0)
      .map(c => [norm(c.part), c.median])
  );
  const compsArr = pricing.comps.slice();
  const bestCompObjFor = (part: string) => {
    const p = norm(part);
    let best: any | undefined;
    let bestScore = 0;
    for (const c of compsArr) {
      const k = norm(c.part);
      const tokensP = new Set(p.split(" ").filter(Boolean));
      const tokensK = new Set(k.split(" ").filter(Boolean));
      const inter = [...tokensP].filter(t => tokensK.has(t)).length;
      const score = inter / Math.max(1, Math.min(tokensP.size, tokensK.size));
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return (bestScore >= 0.3) ? best : undefined;
  };

  const bestCompFor = (part: string) => {
    const p = norm(part);
    let bestKey = ""; let bestScore = 0;
    for (const k of compMapNumber.keys()) {
      const tokensP = new Set(p.split(" ").filter(Boolean));
      const tokensK = new Set(String(k).split(" ").filter(Boolean));
      const inter = [...tokensP].filter(t => tokensK.has(t)).length;
      const score = inter / Math.max(1, Math.min(tokensP.size, tokensK.size));
      if (score > bestScore) { bestScore = score; bestKey = k; }
    }
    return bestKey && bestScore >= 0.3 ? compMapNumber.get(bestKey) : undefined;
  };

  let normalized = baseItems.map(li => {
    const comp = bestCompObjFor(li.part);
    const median = comp?.median;

    // Always normalise missing/vague partsCost using the inferred median
    if (
      (!isFinite(li.partsCost as any) || (li.partsCost || 0) <= 0) &&
      isFinite(median as any) &&
      (median as number) > 0
    ) {
      li.partsCost = median as number;
    } else if (!isFinite(li.partsCost as any)) {
      li.partsCost = 0;
    }

    let partsExplain: string | undefined;
    if (comp && (li.partsCost || 0) > 0) {
      partsExplain =
        `Parts estimate assumes typical ${comp.part.toLowerCase()} pricing ` +
        `(${currency} $${Math.round(comp.p10)}–$${Math.round(comp.p90)} for parts only).`;
    }

    return { ...li, paintUSD: 0, partsExplain };
  });


  /* ───────── Labor rate ───────── */
  function pickLaborRateFallback(city?: string | null): number {
    if (!city) return 95;
    const key = city.toLowerCase().trim();
    return CITY_PRICING[key]?.laborRate ?? 95;
  }
  async function inferLaborRateViaGPT(client: OpenAI, city?: string|null, currency: "CAD"|"USD"="USD"): Promise<number> {
    const sys = [
      "Estimate typical auto body/auto glass labor rate per hour for the given city.",
      "Return JSON { rate: number } in the caller currency; clamp to 60..200."
    ].join(" ");
    const user = JSON.stringify({ city, currency });

    try {
      const chat = await client.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{ role: "system", content: sys }, { role: "user", content: user }],
        response_format: { type: "json_object" },
        temperature: 0.2,
        max_tokens: 120,
      });
      const parsed = JSON.parse(chat.choices?.[0]?.message?.content || "{}");
      const r = Number(parsed?.rate);
      if (isFinite(r)) return Math.max(60, Math.min(200, r));
    } catch {}
    return pickLaborRateFallback(city);
  }

  const laborRate = LABOR_FROM_GPT
    ? await inferLaborRateViaGPT(client, city, currency as any).catch(()=>pickLaborRateFallback(city))
    : pickLaborRateFallback(city);
  if (TRACE) console.log("[EVIDENCE_TRACE] laborRate=%s %s", currency, laborRate);

  /* ───────── Explain & totals (no evidence strings) ───────── */
  function explainFor(part:string) {
    const d = (detections || []).find((dd:any)=> norm(dd.component||"") === norm(part));
    if (!d) return null;
    const m = d.metrics || {}; const r = d.risk || {};
    const bits:string[] = [];
    if (d.type) bits.push(`${String(d.type).replace(/_/g," ")}`);
    if (isFinite(m.lengthPct)) bits.push(`length ~${Math.round(clamp01(m.lengthPct)*100)}%`);
    if (isFinite(m.areaPct)) bits.push(`area ~${Math.round(clamp01(m.areaPct)*100)}%`);
    if (m.touchesEdge) bits.push(`touches edge`);
    if (m.inDriverLOS) bits.push(`in driver LOS`);
    if (m.depthCue) bits.push(`depth: ${m.depthCue}`);
    if (r?.risk_score!=null) bits.push(`risk ${Math.round(clamp01(r.risk_score)*100)}%`);
    if (r?.time_to_fix) bits.push(`fix: ${r.time_to_fix}`);
    return bits.join(", ");
  }

  normalized.forEach(li => {
    const laborCost = +(laborRate * (li.laborHours || 0)).toFixed(2);
    const partsCost = +(li.partsCost || 0);
    const paintCost = +(li.paintUSD || 0);
    li.lineTotal = +(laborCost + partsCost + paintCost).toFixed(2);

    const extra = explainFor(li.part);

    // Friendly, non-evidence rationale (no p10/p90/links/math chains)
    li.why = [
      extra ? `[visual] ${extra}` : null,
      (li.laborHours != null)
        ? `~${li.laborHours}h labor at ${currency} $${laborRate}/h`
        : null,
      `parts estimate included (inferred)`
    ].filter(Boolean).join(" — ");
  });

  const laborSum = normalized.reduce((s, li) => s + laborRate * (li.laborHours || 0), 0);
  const partsSum = normalized.reduce((s, li) => s + (li.partsCost || 0), 0);
  const paintSum = normalized.reduce((s, li) => s + (li.paintUSD || 0), 0);
  const subtotal = +(laborSum + partsSum + paintSum).toFixed(2);
  const contingency = +((subtotal * 0.1)).toFixed(2);
  const estimatedTotal = +(subtotal + contingency).toFixed(2);

  /* ───────── Risk prognosis + projections (unchanged) ───────── */
  const prognosis = await prognosisFromDetectionsViaGPT(
    client,
    { make, model, year },
    detections,
    normalized,
    dominantCategory
  );

  const diffs = await differentialOneLinersViaGPT(client, { make, model, year }, detections, normalized);
  const rbh = prognosis.riskByHorizon || ({} as any);
  const keys = ["h24","d7","d30","m3","m6","y1"] as const;
  let lastNote = "";
  for (const k of keys) {
    const base = cleanRiskNote(String(rbh[k] || ""));
    const extra = cleanRiskNote(String((diffs as any)[k] || ""));
    const combined = (extra ? (base ? `${base} — ${extra}` : extra) : base).trim();
    const filteredNote = filterNoteByCategory(combined, dominantCategory);
    rbh[k] = filteredNote || lastNote;  // fallback to last non-empty note
    if (rbh[k]) lastNote = rbh[k];
  }
  prognosis.riskByHorizon = rbh;

  const calibrated = await calibrateSeverityFromDiffsViaGPT(
    client,
    { make, model, year },
    detections,
    normalized,
    rbh
  );

  const NO_DRIVE_THRESHOLD = 0.72;
  if (calibrated?.severityByHorizon && Object.keys(calibrated.severityByHorizon).length) {
    const sevNow = clamp01(calibrated.severityNow ?? prognosis.severityScore);
    const sevH = enforceMonotone(sevNow, calibrated.severityByHorizon);
    (prognosis as any).severityScore = sevNow;
    (prognosis as any).severityByHorizon = sevH;

    const drvH: any = calibrated.drivableByHorizon || {};
    (prognosis as any).drivableByHorizon = {
      h24: typeof drvH.h24 === "boolean" ? drvH.h24 : sevH.h24 < NO_DRIVE_THRESHOLD,
      d7:  typeof drvH.d7  === "boolean" ? drvH.d7  : sevH.d7  < NO_DRIVE_THRESHOLD,
      d30: typeof drvH.d30 === "boolean" ? drvH.d30 : sevH.d30 < NO_DRIVE_THRESHOLD,
      m3:  typeof drvH.m3  === "boolean" ? drvH.m3  : sevH.m3  < NO_DRIVE_THRESHOLD,
      m6:  typeof drvH.m6  === "boolean" ? drvH.m6  : sevH.m6  < NO_DRIVE_THRESHOLD,
      y1:  typeof drvH.y1  === "boolean" ? drvH.y1  : sevH.y1  < NO_DRIVE_THRESHOLD,
    };

    if (dominantCategory === "body") {
      const latchHint = JSON.stringify({ detections, normalized }).toLowerCase().includes("latch");
      if (!latchHint) {
        (prognosis as any).drivableByHorizon = { h24: true, d7: true, d30: true, m3: true, m6: true, y1: true };
      }
    }

    (prognosis as any).drivable = (prognosis as any).drivableByHorizon.h24;
  }

  // Single source of truth for drivability
  const drivableNow =
    typeof (prognosis as any)?.drivable === "boolean"
      ? (prognosis as any).drivable
      : true;

  const risk = {
    severityPct: clamp01((prognosis as any)?.severityScore),
    drivable: drivableNow,
    recommendedAction: String((prognosis as any)?.recommendedAction || "Monitor and plan repair."),
    timeline: {
      h24: String((prognosis as any)?.riskByHorizon?.h24 || "Low — cosmetic; no immediate change."),
      d7:  String((prognosis as any)?.riskByHorizon?.d7  || "Low — slight spread under paint."),
      d30: String((prognosis as any)?.riskByHorizon?.d30 || "Moderate — flaking paint; growing rust area."),
      m3:  String((prognosis as any)?.riskByHorizon?.m3  || "Moderate — larger refinish area; consider repair."),
      m6:  String((prognosis as any)?.riskByHorizon?.m6  || "High — winter salt can accelerate edge corrosion."),
      y1:  String((prognosis as any)?.riskByHorizon?.y1  || "High — likely perforation at hood lip; refinish/replace."),
    }
  };


  // Category & climate-aware escalation + caps
  const CAT_ESCALATION = {
    tire:      { base: 0.035, hi: 0.07 },
    brakes:    { base: 0.035, hi: 0.07 },
    steering:  { base: 0.035, hi: 0.07 },
    glass:     { base: 0.020, hi: 0.050 },
    body:      { base: 0.008, hi: 0.020 },
    default:   { base: 0.015, hi: 0.035 },
  } as const;

  const cat = (dominantCategory || "default") as keyof typeof CAT_ESCALATION;
  const { base, hi } = (CAT_ESCALATION as any)[cat] || CAT_ESCALATION.default;
  const sev = risk.severityPct;

  const month = new Date().getMonth(); // 0..11
  const cityLower = (city || "").toString().toLowerCase().trim();
  const saltyWinter = (CAD_CITIES.has(cityLower) && (month >= 10 || month <= 2));
  const saltBoost = (cat === "body" && saltyWinter) ? 1.35 : 1.0;

  const weeklyEscalation =
    ((sev >= 0.70) ? hi : (sev >= 0.40) ? (base + hi) / 2 : base) * saltBoost;

  const project = (baseAmt:number, weeks:number) => +(baseAmt * Math.pow(1 + weeklyEscalation, weeks)).toFixed(2);

  const projections = {
    h24: project(estimatedTotal, HORIZON_WEEKS.h24),
    d7:  project(estimatedTotal, HORIZON_WEEKS.d7),
    d30: project(estimatedTotal, HORIZON_WEEKS.d30),
    m3:  project(estimatedTotal, HORIZON_WEEKS.m3),
    m6:  project(estimatedTotal, HORIZON_WEEKS.m6),
    y1:  project(estimatedTotal, HORIZON_WEEKS.y1),
  };

  if (cat === "body") {
    const cap = Math.min(estimatedTotal * 2.0, estimatedTotal + 2000);
    (projections as any).y1 = Math.min((projections as any).y1, cap);
  }

  const saveNow = {
    vs24h: +(projections.h24 - estimatedTotal).toFixed(2),
    vs7d:  +(projections.d7  - estimatedTotal).toFixed(2),
    vs30d: +(projections.d30 - estimatedTotal).toFixed(2),
    vs3mo: +(projections.m3  - estimatedTotal).toFixed(2),
    vs6mo: +(projections.m6  - estimatedTotal).toFixed(2),
    vs1y:  +(projections.y1  - estimatedTotal).toFixed(2),
  };

  /* ───────── Build response ───────── */
  const analysis: Analysis = {
    id: makeId(),
    summary: summaryText,
    city,
    laborRate,
    lineItems: normalized,
    totals: {
      laborUSD: +laborSum.toFixed(2),
      partsUSD: +partsSum.toFixed(2),
      paintUSD: +paintSum.toFixed(2),
      subtotal, contingency, estimatedTotal,
    },
  };

  (analysis as any).vehicle = { make, model, year, vin: vin || null };
  (analysis as any).pricing = pricing;
  (analysis as any).currency = currency;
  (analysis as any).detections = detections;
  (analysis as any).recommendations = recommendations;
  (analysis as any).notes = notes;
  (analysis as any).dominantCategory = dominantCategory;
  (analysis as any).impactContext = impactContext;

  (analysis as any).risk = risk;
  (analysis as any).projections = projections;
  (analysis as any).saveNow = saveNow;

  // Expose prognosis + drivable on the root analysis object
  (analysis as any).prognosis = prognosis;
  (analysis as any).drivable = drivableNow;

  const resp: ApiResp = { ok: true, analysis, env: { OPENAI_API_KEY_present: true } };
  cacheSetLRU(ck, resp);
  return json(200, resp);
}

export async function GET() {
  return json(405, { ok: false, analysisError: "Method Not Allowed" });
}
