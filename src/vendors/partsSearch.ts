// src/vendors/partsSearch.ts
import type { EvidenceItem } from "@/types/evidence";

export type Region = "US"|"CA";

export type StrictFilter = {
  includeAny: string[];
  includeAll?: string[];
  excludeAny?: string[];
  hostAllowlist?: string[]; // optional
};

function fitmentScore(title: string, year?: number, make?: string, model?: string) {
  const t = (title||"").toLowerCase();
  let s = 0;
  if (year && t.includes(String(year))) s += 0.25;
  if (make && t.includes((make||"").toLowerCase())) s += 0.35;
  if (model && t.includes((model||"").toLowerCase())) s += 0.25;
  if (/\boem\b|\bgenuine\b|\bdealer\b|\bfactory\b|\boe\b/.test(t)) s += 0.15;
  return Math.max(0, Math.min(1, s));
}
function inferCluster(title: string, condition?: string): "OE"|"Aftermarket"|"Used" {
  const t = (title||"").toLowerCase();
  const c = (condition||"").toLowerCase();
  if (/used|pre[-\s]?owned|take[-\s]?off/.test(t) || /used/.test(c)) return "Used";
  if (/\boem\b|\bgenuine\b|\bdealer\b|\bfactory\b|\boe\b/.test(t)) return "OE";
  return "Aftermarket";
}
function parseMoney(x?: string): number | null {
  if (!x) return null;
  const m = String(x).match(/([\d.,]+)/);
  if (!m) return null;
  return +m[1].replace(/,/g,"");
}
function tok(hay: string, k: string) { return hay.includes(k.toLowerCase()); }
function passesStrict(title: string, url: string, f?: StrictFilter) {
  if (!f) return true;
  const t = (title||"").toLowerCase();
  if (f.hostAllowlist?.length) {
    const u = (url||"").toLowerCase();
    if (!f.hostAllowlist.some(h=>u.includes(h))) return false;
  }
  if (f.includeAny?.length && !f.includeAny.some(k=>tok(t,k))) return false;
  if (f.includeAll?.length && !f.includeAll.every(k=>tok(t,k))) return false;
  if (f.excludeAny?.some(k=>tok(t,k))) return false;
  return true;
}

/** Google Shopping (SerpAPI) strict parts search */
export async function fetchPartsStrict({
  apiKey, keywords, region, year, make, model, max = 80, intentFilter
}: {
  apiKey: string;
  keywords: string;
  region: Region;
  year?: number; make?: string; model?: string;
  max?: number;
  intentFilter?: StrictFilter;
}): Promise<EvidenceItem[]> {
  const gl = region === "CA" ? "ca" : "us";
  const params = new URLSearchParams({
    engine: "google_shopping",
    q: keywords,
    hl: "en",
    gl,
    num: String(Math.min(100, Math.max(10, max))),
    api_key: apiKey,
  });
  const url = `https://serpapi.com/search.json?${params.toString()}`;

  const r = await fetch(url);
  if (!r.ok) return [];
  const j = await r.json();
  const rows: any[] = j?.shopping_results || j?.product_results || [];

  const out: EvidenceItem[] = [];
  for (const it of rows) {
    const title: string = it?.title || "";
    const link: string = it?.link || it?.product_link || "";
    if (!passesStrict(title, link, intentFilter)) continue;

    const currency: "USD"|"CAD" =
      (it?.currency && (it.currency === "USD" || it.currency === "CAD"))
        ? it.currency
        : (region === "CA" ? "CAD" : "USD");

    let price =
      typeof it?.extracted_price === "number"
        ? it.extracted_price
        : parseMoney(it?.price || it?.sale_price || it?.excerpt);
    if (!title || !link || !Number.isFinite(price)) continue;

    const ship = parseMoney(it?.shipping) ?? 0;
    const cluster = inferCluster(title, it?.condition);
    const score = fitmentScore(title, year, make, model);

    out.push({
      vendor: it?.source || "Google Shopping",
      url: link,
      title,
      currency,
      price: +(+price).toFixed(2),
      shipping: +ship.toFixed(2),
      total: +((+price) + (+ship)).toFixed(2),
      condition: cluster,
      oemPN: undefined,
      fitmentScore: score
    });
    if (out.length >= max) break;
  }
  return out;
}
