// src/vendors/serviceCosts.ts
import type { EvidenceItem } from "@/types/evidence";
import type { StrictFilter, Region } from "./partsSearch";

function hostOf(url: string) {
  try { return new URL(url).hostname.replace(/^www\./,''); } catch { return "Website"; }
}
function midFromSnippet(s: string): number | null {
  const txt = (s||"").replace(/\u2013|\u2014/g,"-");
  const reR = /\$\s?(\d{2,5})\s?(?:-|to)\s?\$?\s?(\d{2,5})/i;
  const reS = /\$\s?(\d{2,5})/i;
  const mR = txt.match(reR);
  if (mR) {
    const a = +mR[1], b = +mR[2];
    if (Number.isFinite(a) && Number.isFinite(b)) return Math.round((a+b)/2);
  }
  const mS = txt.match(reS);
  if (mS) { const v = +mS[1]; if (Number.isFinite(v)) return v; }
  return null;
}
function strictTextPass(title: string, snippet: string, url: string, f?: StrictFilter) {
  if (!f) return true;
  const t = `${(title||"")} ${(snippet||"")}`.toLowerCase();
  if (f.hostAllowlist?.length) {
    const u = (url||"").toLowerCase();
    if (!f.hostAllowlist.some(h => u.includes(h))) return false;
  }
  if (f.includeAny?.length && !f.includeAny.some(k => t.includes(k.toLowerCase()))) return false;
  if (f.includeAll?.length && !f.includeAll.every(k => t.includes(k.toLowerCase()))) return false;
  if (f.excludeAny?.some(k => t.includes(k.toLowerCase()))) return false;
  return true;
}

/** Pulls mid-point “cost” values from web (SerpAPI Google). */
export async function fetchServiceCosts({
  apiKey, queries, region, max = 12, intentFilter
}: {
  apiKey: string;
  queries: string[];
  region: Region;
  max?: number;
  intentFilter?: StrictFilter;
}): Promise<EvidenceItem[]> {
  const gl = region === "CA" ? "ca" : "us";
  const out: EvidenceItem[] = [];

  for (const q of queries) {
    const params = new URLSearchParams({
      engine: "google",
      q,
      hl: "en",
      gl,
      num: "10",
      api_key: apiKey,
    });
    const url = `https://serpapi.com/search.json?${params.toString()}`;
    const r = await fetch(url);
    if (!r.ok) continue;
    const j = await r.json();
    const org: any[] = Array.isArray(j?.organic_results) ? j.organic_results : [];

    for (const o of org) {
      const title = o?.title || "";
      const link = o?.link || "";
      const snippet = o?.snippet || "";
      if (!strictTextPass(title, snippet, link, intentFilter)) continue;

      // require “price-y” pages
      if (!/\bcost|price|estimate|replacement|repair\b/i.test(title + " " + snippet)) continue;

      const mid = midFromSnippet(snippet);
      if (!Number.isFinite(mid)) continue;

      out.push({
        vendor: hostOf(link),
        url: link,
        title: title || "Service price",
        currency: (region === "CA" ? "CAD" : "USD"),
        price: mid!,
        shipping: 0,
        total: mid!,
        condition: "Materials",
        fitmentScore: 0.5
      });
      if (out.length >= max) break;
    }
    if (out.length >= max) break;
  }

  return out;
}
