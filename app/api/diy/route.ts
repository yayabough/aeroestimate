// app/api/diy/route.ts
import OpenAI from "openai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

type CurrencyCode = "USD" | "CAD";

type Body = {
  analysis: any; // full object returned by /api/analyze
  vehicle?: { make?: string; model?: string; year?: number; vin?: string };
  currency?: CurrencyCode; // optional: force USD/CAD
};

/* ───────────────────────── Utilities ───────────────────────── */

const VALID_CUR: Record<string, CurrencyCode> = { usd: "USD", cad: "CAD" };

function pickCurrency(reqCur: any, analysis: any): CurrencyCode {
  const fromReq = (String(reqCur || "") || "").toLowerCase();
  if (VALID_CUR[fromReq]) return VALID_CUR[fromReq];
  const fromAnalysis = (String(analysis?.pricing?.currency || analysis?.currency || "") || "").toLowerCase();
  if (VALID_CUR[fromAnalysis]) return VALID_CUR[fromAnalysis];
  return "USD";
}

function clamp(n: any, lo: number, hi: number, dflt = lo): number {
  const x = Number(n);
  if (!Number.isFinite(x)) return dflt;
  return Math.max(lo, Math.min(hi, x));
}

function nz(n: any, d = 0): number {
  const x = Number(n);
  return Number.isFinite(x) ? x : d;
}

function toStr(x: any) {
  return typeof x === "string" ? x : (x == null ? "" : String(x));
}

function mergeNotes(a?: string, b?: string) {
  const s = [toStr(a).trim(), toStr(b).trim()].filter(Boolean);
  return Array.from(new Set(s)).join(" · ");
}

type Item = { name: string; qty?: number; unit?: string; priceMin: number; priceMax: number; notes?: string };

function sanitizeItem(raw: any): Item | null {
  const name = toStr(raw?.name || raw?.label || raw?.part || "").trim();
  if (!name) return null;
  const qty = nz(raw?.qty ?? raw?.quantity, 1);
  let pMin = nz(raw?.priceMin, 0);
  let pMax = nz(raw?.priceMax, pMin);
  if (pMin < 0) pMin = 0;
  if (pMax < pMin) pMax = pMin;
  return {
    name,
    qty: qty > 0 && Number.isFinite(qty) ? qty : 1,
    unit: toStr(raw?.unit || ""),
    priceMin: +pMin.toFixed(2),
    priceMax: +pMax.toFixed(2),
    notes: toStr(raw?.notes || "").trim() || undefined,
  };
}

/** Deduplicate by case-insensitive name. Merge qty (sum), widen price range, and join notes. */
function dedupItems(items: Item[]): Item[] {
  const map = new Map<string, Item>();
  for (const it of items) {
    const key = it.name.toLowerCase();
    if (!map.has(key)) {
      map.set(key, { ...it });
    } else {
      const cur = map.get(key)!;
      cur.qty = nz(cur.qty, 1) + nz(it.qty, 1);
      cur.priceMin = Math.min(cur.priceMin, it.priceMin);
      cur.priceMax = Math.max(cur.priceMax, it.priceMax);
      cur.notes = mergeNotes(cur.notes, it.notes) || undefined;
      map.set(key, cur);
    }
  }
  // Round & normalize one more time
  return Array.from(map.values()).map((x) => ({
    ...x,
    qty: x.qty && x.qty > 0 ? +x.qty : 1,
    priceMin: +Math.max(0, x.priceMin).toFixed(2),
    priceMax: +Math.max(x.priceMin, x.priceMax).toFixed(2),
  }));
}

/** Sum of ranges (qty-aware). */
function sumRange(items: Item[]): [number, number] {
  return items.reduce<[number, number]>(
    ([mn, mx], it) => [
      mn + (nz(it.priceMin, 0) * (nz(it.qty, 1) || 1)),
      mx + (nz(it.priceMax, 0) * (nz(it.qty, 1) || 1)),
    ],
    [0, 0]
  );
}

function ensureTime(low: any, high: any): [number, number] {
  let lo = nz(low, 1);
  let hi = nz(high, Math.max(1, lo));
  if (lo <= 0 && hi > 0) lo = Math.max(0.5, hi * 0.5);
  if (hi < lo) hi = lo;
  // clamp to sane bounds
  lo = clamp(lo, 0.25, 40, 1);
  hi = clamp(hi, lo, 80, Math.max(lo, hi));
  return [+lo.toFixed(1), +hi.toFixed(1)];
}

function canonicalSteps(raw: any): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const s of raw) {
    if (typeof s === "string") out.push(s.trim());
    else if (s && typeof s === "object") {
      const txt = toStr(s.instruction || s.text || s.desc || s.step || s.title).trim();
      if (txt) out.push(txt);
    }
  }
  // de-dup & keep short
  return Array.from(new Set(out.filter(Boolean))).slice(0, 20);
}

function ensureDifficulty(d: any): number {
  return clamp(d, 1, 5, 2);
}

function bestTitleFromAnalysis(analysis: any): string {
  const li = Array.isArray(analysis?.lineItems) ? analysis.lineItems : [];
  if (li.length) {
    const head = li[0];
    const part = toStr(head?.part).trim();
    const act = toStr(head?.action).trim();
    if (part && act) return `${act} — ${part}`;
    if (part) return `DIY plan — ${part}`;
  }
  return "DIY repair plan";
}

function fallbackDIY(analysis: any, currency: CurrencyCode) {
  // Lightweight heuristic based on line items
  const partCost = nz(analysis?.totals?.partsUSD, 0);
  const hasGlass = (analysis?.lineItems || []).some((x: any) => /windshield|glass/i.test(String(x?.part)));
  const hasTire = (analysis?.lineItems || []).some((x: any) => /tire|tyre/i.test(String(x?.part)));
  const tricky = (analysis?.lineItems || []).some((x: any) => /sensor|calibr|adas|module/i.test(String(x?.part)));

  const baseTools: Item[] = [
    { name: "Metric socket set", priceMin: 35, priceMax: 70 },
    { name: "Torque wrench", priceMin: 40, priceMax: 120 },
    { name: "Jack stands (pair)", priceMin: 35, priceMax: 80 },
    { name: "Safety glasses & gloves", priceMin: 10, priceMax: 25 },
  ];
  if (hasGlass) baseTools.push({ name: "Trim tools", priceMin: 15, priceMax: 30 });
  if (hasTire) baseTools.push({ name: "Tire plug kit", priceMin: 7, priceMax: 35 });

  const parts: Item[] = [
    { name: "Replacement part(s)", priceMin: Math.max(15, 0.6 * partCost), priceMax: Math.max(30, 1.1 * partCost) },
    { name: "Consumables (cleaners, rags, sealant)", priceMin: 10, priceMax: 30 },
  ];

  const [tMin, tMax] = sumRange(dedupItems(baseTools));
  const [pMin, pMax] = sumRange(dedupItems(parts));

  const steps: string[] = [
    "Park on level ground, engage parking brake, disconnect battery if working near electrical modules.",
    "Inspect the area and confirm the exact failure (compare to the photo).",
    "Lay out tools and parts; protect painted surfaces with tape or fender covers.",
    "Remove covers/fasteners in the correct sequence; keep hardware organized.",
    "Install the new part; torque fasteners to spec.",
    "Check for leaks/noise/binding; road‑test at low speed.",
    "Re‑torque after a short drive if applicable.",
  ];

  const safety: string[] = [
    "Use rated jack stands and chock wheels.",
    "Wear eye/hand protection.",
    ...(hasGlass ? ["Avoid driving with cracks contacting the edge; risk of propagation."] : []),
    ...(hasTire ? ["Do not drive on a tire with sidewall damage; replace rather than plug."] : []),
    ...(tricky ? ["Calibration may be required after sensor‑related work; verify with service info."] : []),
  ];

  // Heuristic time/difficulty
  const [low, high] = ensureTime(1.0, tricky ? 4.0 : 2.5);
  const difficulty = tricky ? 3 : 2;

  const diyTotalMin = +(tMin + pMin).toFixed(2);
  const diyTotalMax = +(tMax + pMax).toFixed(2);
  const estimateTotal = nz(analysis?.totals?.estimatedTotal, NaN);

  return {
    title: bestTitleFromAnalysis(analysis),
    timeHoursLow: low,
    timeHoursHigh: high,
    difficulty,
    tools: dedupItems(baseTools),
    parts: dedupItems(parts),
    steps,
    safety,
    diyTotalMin,
    diyTotalMax,
    ...(Number.isFinite(estimateTotal)
      ? {
          savingsVsEstimateMin: Math.max(0, +(estimateTotal - diyTotalMax).toFixed(2)),
          savingsVsEstimateMax: Math.max(0, +(estimateTotal - diyTotalMin).toFixed(2)),
        }
      : {}),
    currency,
  };
}

function sanitizePlan(plan: any, currency: CurrencyCode, analysis: any) {
  // Title
  const title = toStr(plan?.title).trim() || bestTitleFromAnalysis(analysis);

  // Items
  const rawTools = Array.isArray(plan?.tools) ? plan.tools : [];
  const rawParts = Array.isArray(plan?.parts) ? plan.parts : [];
  const tools = dedupItems(rawTools.map(sanitizeItem).filter(Boolean) as Item[]);
  const parts = dedupItems(rawParts.map(sanitizeItem).filter(Boolean) as Item[]);

  // Totals
  let [toolsMin, toolsMax] = sumRange(tools);
  let [partsMin, partsMax] = sumRange(parts);

  // widen if items are sparse
  if (!tools.length && !parts.length) {
    toolsMin = toolsMax = 0;
    partsMin = partsMax = 0;
  }
  let diyTotalMin = nz(plan?.diyTotalMin, toolsMin + partsMin);
  let diyTotalMax = nz(plan?.diyTotalMax, Math.max(diyTotalMin, toolsMax + partsMax));
  if (diyTotalMin < 0) diyTotalMin = 0;
  if (diyTotalMax < diyTotalMin) diyTotalMax = diyTotalMin;

  // Time & difficulty
  const [timeLow, timeHigh] = ensureTime(plan?.timeHoursLow, plan?.timeHoursHigh);
  const difficulty = ensureDifficulty(plan?.difficulty);

  // Steps & safety
  const steps = canonicalSteps(plan?.steps);
  const safety = canonicalSteps(plan?.safety);

  // Savings
  const estimateTotal = nz(analysis?.totals?.estimatedTotal, NaN);
  const savingsMin = Number.isFinite(estimateTotal) ? Math.max(0, +(estimateTotal - diyTotalMax).toFixed(2)) : undefined;
  const savingsMax = Number.isFinite(estimateTotal) ? Math.max(0, +(estimateTotal - diyTotalMin).toFixed(2)) : undefined;

  return {
    title,
    timeHoursLow: timeLow,
    timeHoursHigh: timeHigh,
    difficulty,
    tools,
    parts,
    steps,
    safety,
    diyTotalMin: +diyTotalMin.toFixed(2),
    diyTotalMax: +diyTotalMax.toFixed(2),
    ...(savingsMin != null ? { savingsVsEstimateMin: savingsMin } : {}),
    ...(savingsMax != null ? { savingsVsEstimateMax: savingsMax } : {}),
    currency,
  };
}

/* ───────────────────────── Route ───────────────────────── */

export async function POST(req: Request) {
  let body: Body = { analysis: null as any };
  try { body = await req.json(); } catch {}
  const { analysis, vehicle, currency: reqCurrency } = body || {};
  if (!analysis) return new Response(JSON.stringify({ ok: false, error: "analysis required" }), { status: 400 });

  const currency = pickCurrency(reqCurrency, analysis);

  // If no API key, or user disabled, return a fallback DIY
  if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY.trim().length < 12) {
    return new Response(JSON.stringify({ ok: true, diy: fallbackDIY(analysis, currency) }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Build the prompt for a *practical, itemized* DIY plan.
  const sys =
    "You are an experienced automotive service writer. Produce a concise, realistic DIY plan tailored to the provided analysis JSON. Respond with STRICT JSON only and in English.";

  const user = `
Return STRICT JSON with this exact shape:
{
  "title": string,
  "timeHoursLow": number,
  "timeHoursHigh": number,
  "difficulty": number,       // 1..5
  "tools": [ { "name": string, "qty"?: number, "unit"?: string, "priceMin": number, "priceMax": number, "notes"?: string } ],
  "parts": [ { "name": string, "qty"?: number, "unit"?: string, "priceMin": number, "priceMax": number, "notes"?: string } ],
  "steps": string[],          // short, safe, ordered
  "safety": string[],         // concise safety bullets
  "diyTotalMin": number,      // sum of ranges (qty-aware)
  "diyTotalMax": number,
  "currency": "${currency}"
}

Rules:
- Output English only.
- Use ${currency} for all prices.
- Tools must be required for THIS repair (avoid exotic items unless the analysis strongly indicates them).
- If the analysis mentions glass cracks near the edge or tire sidewall damage, call that out in steps/safety.
- Prefer ranges for tools/parts based on common North American retail pricing; widen ranges if uncertain.
- Respect calibration/relearn ONLY if the analysis indicates sensors/ADAS or modules.
- If the analysis is vague, produce a conservative plan with broader price/time ranges.

Context:
Vehicle: ${(vehicle?.year || analysis?.vehicle?.year) ?? ""} ${(vehicle?.make || analysis?.vehicle?.make) ?? ""} ${(vehicle?.model || analysis?.vehicle?.model) ?? ""}
City: ${analysis?.city ?? ""}
Currency: ${currency}
Analysis JSON:
${JSON.stringify(analysis ?? {}, null, 2)}
`.trim();

  // Call the LLM
  let raw = "{}";
  try {
    const resp = await openai.chat.completions.create({
      model: process.env.DIY_MODEL || "gpt-4o",
      temperature: 0.2,
      seed: 42,
      response_format: { type: "json_object" },
      max_tokens: 1500,
      messages: [
        { role: "system", content: sys },
        { role: "user", content: user },
      ],
    });
    raw = resp.choices?.[0]?.message?.content || "{}";
  } catch (e: any) {
    // Fallback if the API call fails for any reason
    return new Response(JSON.stringify({ ok: true, diy: fallbackDIY(analysis, currency) }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Parse and sanitize
  let parsed: any = {};
  try { parsed = JSON.parse(raw); } catch { parsed = {}; }

  const diy = sanitizePlan(parsed, currency, analysis);

  return new Response(JSON.stringify({ ok: true, diy }), {
    headers: { "Content-Type": "application/json" },
  });
}
