// app/api/prognosis/compute.ts
import OpenAI from "openai";

/** ---- Minimal shared types ---- */
export type CurrencyCode = "USD" | "CAD";
export type LineItem = {
part: string;
action: string;
severity?: "Minor" | "Moderate" | "Major";
laborHours?: number;
partsCost?: number;
paintUSD?: number;
lineTotal?: number;
why?: string;
};
export type Analysis = {
id: string;
summary: string;
city?: string | null;
laborRate: number;
lineItems: LineItem[];
totals: { subtotal: number; contingency: number; estimatedTotal: number };
vehicle?: { make?: string; model?: string; year?: number; vin?: string | null };
currency?: CurrencyCode;
detections?: any[];
};
export type Prognosis = {
severityScore: number;
severityByHorizon: { h24:number; d7:number; d30:number; m3:number; m6:number; y1:number };
drivable: boolean;
drivableByHorizon: { h24:boolean; d7:boolean; d30:boolean; m3:boolean; m6:boolean; y1:boolean };
riskByHorizon: { h24:string; d7:string; d30:string; m3:string; m6:string; y1:string };
rationale?: string;
costGrowth?: { h24:number; d7:number; d30:number; m3:number; m6:number; y1:number };
};

const H_ORDER: Array<keyof Prognosis["severityByHorizon"]> = ["h24","d7","d30","m3","m6","y1"];

const clamp01 = (x: unknown) => {
const n = Number(x);
if (!isFinite(n)) return 0;
return Math.min(1, Math.max(0, n));
};
function ensureMonotonic(map: Partial<Record<string, number>>): Record<string, number> {
const out: Record<string, number> = {};
let last = 0;
for (const k of H_ORDER) {
const v = clamp01(map[k] ?? last);
out[k] = v < last ? last : v;
last = out[k];
}
return out;
}
function coerceBoolMap(map?: Record<string, unknown>, nowFallback?: boolean) {
const out: Record<string, boolean> = { h24: !!nowFallback, d7: !!nowFallback, d30: !!nowFallback, m3: !!nowFallback, m6: !!nowFallback, y1: !!nowFallback };
for (const k of H_ORDER) if (typeof map?.[k] === "boolean") out[k] = map![k] as boolean;
// once it flips to false, keep false onward
let seenNo = false;
for (const k of H_ORDER) { if (seenNo) out[k] = false; else if (out[k] === false) seenNo = true; }
return out as Prognosis["drivableByHorizon"];
}

/** Heuristic fallbacks when the model isn’t available. */
function heuristicPrognosis(a: Analysis): Prognosis {
const txt = [
a.summary || "",
...((a.lineItems || []).map(li => `${li.part} ${li.action}`)),
].join(" ").toLowerCase();

const total = Number(a.totals?.estimatedTotal || 0);

const BAD = [
"airbag", "srs", "seatbelt pretensioner",
"frame", "unibody", "pillar", "roof", "structur",
"steering", "suspension", "control arm", "tie rod", "axle",
"brake", "caliper", "rotor", "master cylinder",
"coolant", "radiator", "overheat", "leak", "fuel", "fuel line",
"wheel bent", "rim bent", "tire blowout",
"windshield replace", "windshield - replace", "glass shattered",
"no start", "won't start", "tow"
];

const hits = BAD.filter(k => txt.includes(k));
// also treat some specific parts/actions as red flags
const li = a.lineItems || [];
const redByPart = li.some(x =>
/airbag|frame|pillar|roof|suspension|steering|axle|brake|radiator|coolant|fuel|windshield/i.test(`${x.part} ${x.action}`)
);
const redByLabor = li.some(x => (x.laborHours || 0) >= 6 && /front|roof|pillar|frame|windshield/i.test(x.part || ""));
const veryHighCost = total >= 2000;  // tune as you like

const unsafe = redByPart || redByLabor || hits.length > 0 || veryHighCost;

// Severity grows with cost + red flags
const baseSev = clamp01(total / 4000 + (hits.length ? 0.3 : 0) + (redByPart ? 0.3 : 0));
const sev = ensureMonotonic({
h24: baseSev,
d7: Math.min(1, baseSev + 0.1),
d30: Math.min(1, baseSev + 0.2),
m3: Math.min(1, baseSev + 0.3),
m6: Math.min(1, baseSev + 0.35),
y1: Math.min(1, baseSev + 0.4),
});

const drivableNow = !unsafe;
const drivMap = coerceBoolMap(undefined, drivableNow);

const why = unsafe
? (hits.length
? `Unsafe indicators detected: ${hits.slice(0,3).join(", ")}.`
: veryHighCost
? "Damage extent and cost suggest possible structural or safety impairment."
: "Risk to critical systems (glass/structure/steering/suspension) inferred from parts and labor.")
: "No critical systems flagged by heuristics; drive short distances with caution and book a repair.";

const risk = {
h24: unsafe ? "Risk of unsafe operation now (visibility/structure/mechanics)." : "Low immediate risk.",
d7:  unsafe ? "Do not delay repair; risks may increase." : "Schedule repair; minor risk increase possible.",
d30: unsafe ? "Likely unsafe to drive; repair before use." : "Repair recommended to avoid wear and higher costs.",
m3:  unsafe ? "Driving discouraged; safety systems may be compromised." : "Prolonged delay may escalate costs.",
m6:  unsafe ? "High safety risk." : "Risk increases with time.",
y1:  unsafe ? "Very high safety risk." : "Repair well before this horizon.",
};

return {
severityScore: baseSev,
severityByHorizon: sev as Prognosis["severityByHorizon"],
drivable: drivableNow,
drivableByHorizon: drivMap,
riskByHorizon: risk,
rationale: why,
costGrowth: { h24: 0.05, d7: 0.1, d30: 0.2, m3: 0.3, m6: 0.35, y1: 0.4 },
};
}

export async function computePrognosisFromModel(
analysis: Analysis,
opts?: { model?: string; imageDataUrl?: string }
) : Promise<Prognosis> {
const apiKey = process.env.OPENAI_API_KEY;
const client = apiKey ? new OpenAI({ apiKey }) : undefined;
const model = opts?.model ?? (process.env.OPENAI_VISION_MODEL || "gpt-4o-mini");

// Always start from a safe heuristic; try to improve with the model if available.
let best = heuristicPrognosis(analysis);

if (!client) return best;

// Build a compact JSON input for the model
const input = {
vehicle: analysis.vehicle ?? {},
city: analysis.city ?? null,
laborRate: analysis.laborRate,
totals: analysis.totals,
summary: analysis.summary,
lineItems: (analysis.lineItems || []).map(li => ({
part: li.part, action: li.action, severity: li.severity, laborHours: li.laborHours, partsCost: li.partsCost
})),
detections: (analysis.detections || []).slice(0, 10).map((d: any) => ({
component: d?.component || d?.label || null, damage: d?.damage || d?.type || null, confidence: d?.confidence ?? null
})),
};

const system =
`You are an automotive damage risk specialist. Return ONLY JSON matching:
{
  "severityScore": number,
  "severityByHorizon": { "h24": number, "d7": number, "d30": number, "m3": number, "m6": number, "y1": number },
  "drivable": boolean,
  "drivableByHorizon": { "h24": boolean, "d7": boolean, "d30": boolean, "m3": boolean, "m6": boolean, "y1": boolean },
  "riskByHorizon": { "h24": string, "d7": string, "d30": string, "m3": string, "m6": string, "y1": string },
  "rationale": string,
  "costGrowth"?: { "h24": number, "d7": number, "d30": number, "m3": number, "m6": number, "y1": number }
}
Rules: severity 0..1 and non-decreasing across horizons; notes short & specific; be conservative.`;

// Build messages; include image when provided (vision)
const userContent: any[] = [
  { type: "text", text: "Estimate context follows as JSON." },
  { type: "text", text: JSON.stringify(input) },
];

if (opts?.imageDataUrl) {
  // Make sure we hand Chat Completions an object with { url }
  const url =
    opts.imageDataUrl.startsWith("data:")
      ? opts.imageDataUrl
      : `data:image/jpeg;base64,${opts.imageDataUrl}`;
  userContent.unshift({
    type: "image_url",
    image_url: { url, detail: "high" }, // << object, not string
  });
}


try {
const resp = await client.chat.completions.create({
model,
temperature: 0.0,
response_format: { type: "json_object" },
messages: [
{ role: "system", content: system },
{ role: "user", content: userContent as any },
],
});
const content = resp.choices[0]?.message?.content ?? "{}";
let raw: any = {};
try { raw = JSON.parse(content); } catch { raw = {}; }


const sevNow = clamp01(raw?.severityScore ?? best.severityScore);
const sevMap = ensureMonotonic({
  h24: raw?.severityByHorizon?.h24 ?? sevNow,
  d7:  raw?.severityByHorizon?.d7  ?? sevNow,
  d30: raw?.severityByHorizon?.d30 ?? sevNow,
  m3:  raw?.severityByHorizon?.m3  ?? sevNow,
  m6:  raw?.severityByHorizon?.m6  ?? sevNow,
  y1:  raw?.severityByHorizon?.y1  ?? sevNow,
});
const drivNow = typeof raw?.drivable === "boolean" ? raw.drivable : best.drivable;
const drivMap = coerceBoolMap(raw?.drivableByHorizon, drivNow);
const notes = {
  h24: raw?.riskByHorizon?.h24 ?? best.riskByHorizon.h24,
  d7:  raw?.riskByHorizon?.d7  ?? best.riskByHorizon.d7,
  d30: raw?.riskByHorizon?.d30 ?? best.riskByHorizon.d30,
  m3:  raw?.riskByHorizon?.m3  ?? best.riskByHorizon.m3,
  m6:  raw?.riskByHorizon?.m6  ?? best.riskByHorizon.m6,
  y1:  raw?.riskByHorizon?.y1  ?? best.riskByHorizon.y1,
};
const costGrowth = raw?.costGrowth ? {
  h24: clamp01(raw.costGrowth.h24),
  d7:  clamp01(raw.costGrowth.d7),
  d30: clamp01(raw.costGrowth.d30),
  m3:  clamp01(raw.costGrowth.m3),
  m6:  clamp01(raw.costGrowth.m6),
  y1:  clamp01(raw.costGrowth.y1),
} : best.costGrowth;

best = {
  severityScore: sevNow,
  severityByHorizon: sevMap as Prognosis["severityByHorizon"],
  drivable: drivNow,
  drivableByHorizon: drivMap,
  riskByHorizon: notes,
  rationale: typeof raw?.rationale === "string" ? raw.rationale : best.rationale,
  costGrowth,
};


} catch (e) {
// keep heuristic
console.error("OpenAI prognosis error:", e);
}

return best;
}
