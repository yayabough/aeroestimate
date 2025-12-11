// app/api/comps/route.ts
import { NextResponse } from "next/server";

/**
 * POST { make, model, year, parts: string[], region?: "CA" | "US" }
 * -> { ok, method, currency, comps: [{ part, median, p10, p90, count, samples:[{source,link,price}], altLinks:{ebay:string, rockauto:string, autozone:string, carid:string}}] }
 *
 * ENV:
 *  - EBAY_APP_ID (preferred) or EBAY_CLIENT_ID (fallback)
 *  - Optional: EBAY_GLOBAL_ID to force marketplace (e.g. EBAY-ENCA or EBAY-US)
 */

type Body = {
  make?: string;
  model?: string;
  year?: number;
  parts?: string[];
  region?: "CA" | "US";
};

function norm(s: string) { return (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
function titleCase(s: string) { return s.replace(/\w\S*/g, t => t[0].toUpperCase() + t.slice(1).toLowerCase()); }

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base] + ((sorted[base + 1] ?? sorted[base]) - sorted[base]) * rest;
}

function trimmedMedian(nums: number[], trim = 0.20) {
  if (!nums.length) return NaN;
  const s = nums.slice().sort((a, b) => a - b);
  const cut = Math.floor(s.length * trim);
  const w = s.slice(cut, s.length - cut);
  if (!w.length) return NaN;
  const mid = Math.floor(w.length / 2);
  return w.length % 2 ? w[mid] : (w[mid - 1] + w[mid]) / 2;
}

function expandKeywords(base: string): string[] {
  // Keep it generic: original + singular/plural + hyphen/space variants.
  const words = norm(base).split(" ").filter(Boolean);
  const joined = words.join(" ");
  const hyphen = words.join("-");
  const pluralize = (w: string) => (w.endsWith("s") ? w : w + "s");
  const singularize = (w: string) => (w.endsWith("s") ? w.slice(0, -1) : w);

  const v1 = joined;
  const v2 = hyphen;
  const v3 = words.map(pluralize).join(" ");
  const v4 = words.map(singularize).join(" ");
  return Array.from(new Set([v1, v2, v3, v4])).filter(Boolean);
}

function ebaySearchURL(region: "CA" | "US", phrase: string) {
  const q = encodeURIComponent(phrase);
  return region === "CA"
    ? `https://www.ebay.ca/sch/i.html?_nkw=${q}&LH_BIN=1&LH_ItemCondition=1000`
    : `https://www.ebay.com/sch/i.html?_nkw=${q}&LH_BIN=1&LH_ItemCondition=1000`;
}
function rockautoSearchURL(make: string, model: string, year: number, phrase: string) {
  const q = encodeURIComponent(`${year} ${make} ${model} ${phrase}`);
  // Deep category links require part-type IDs; until mapped, use site search:
  return `https://www.rockauto.com/en/partssearch/?partnum=${q}`;
}
function autozoneSearchURL(make: string, model: string, year: number, phrase: string) {
  const q = encodeURIComponent(`${year} ${make} ${model} ${phrase}`);
  return `https://www.autozone.com/searchresult?searchText=${q}`;
}
function caridSearchURL(make: string, model: string, year: number, phrase: string) {
  const q = encodeURIComponent(`${year} ${make} ${model} ${phrase}`);
  return `https://www.carid.com/search/${q}.html`;
}

export async function POST(req: Request) {
  const EBAY_APP_ID = (process.env.EBAY_APP_ID || process.env.EBAY_CLIENT_ID || "").trim();
  if (!EBAY_APP_ID) {
    return NextResponse.json({ ok: false, error: "EBAY_APP_ID missing" }, { status: 500 });
  }

  let body: Body = {};
  try { body = await req.json(); } catch {}
  const { make = "", model = "", year = 0, parts = [], region = "US" } = body;

  const envGlobal = process.env.EBAY_GLOBAL_ID?.trim();
  const useCA = envGlobal ? envGlobal.toUpperCase() === "EBAY-ENCA" : region === "CA";
  const siteid = useCA ? "2" : "0";
  const globalId = useCA ? "EBAY-ENCA" : "EBAY-US";
  const currency = useCA ? "CAD" : "USD";
  const regionTag: "CA" | "US" = useCA ? "CA" : "US";

  async function fetchEbaySet(phrase: string) {
    const keywords = encodeURIComponent(`${year} ${make} ${model} ${phrase}`);
    const url =
      `https://svcs.ebay.com/services/search/FindingService/v1` +
      `?OPERATION-NAME=findItemsByKeywords` +
      `&SERVICE-VERSION=1.13.0` +
      `&SECURITY-APPNAME=${encodeURIComponent(EBAY_APP_ID)}` +
      `&RESPONSE-DATA-FORMAT=JSON` +
      `&REST-PAYLOAD=true` +
      `&GLOBAL-ID=${globalId}` +
      `&siteid=${siteid}` +
      `&keywords=${keywords}` +
      `&categoryId=6028` + // Auto Parts & Accessories
      `&itemFilter(0).name=ListingType&itemFilter(0).value=FixedPrice` +
      `&itemFilter(1).name=Condition&itemFilter(1).value=New` +
      `&outputSelector(0)=ShippingInfo` +
      `&paginationInput.entriesPerPage=100`;

    const r = await fetch(url, { cache: "no-store" });
    const j = await r.json();
    const items = j?.findItemsByKeywordsResponse?.[0]?.searchResult?.[0]?.item ?? [];

    function money(n: any) { const x = +n; return Number.isFinite(x) ? x : NaN; }

    return (items as any[]).map((it: any) => {
      const price = money(it?.sellingStatus?.[0]?.currentPrice?.[0]?.__value__);
      const cur   = String(it?.sellingStatus?.[0]?.currentPrice?.[0]?.["@currencyId"] ?? "");
      const ship  = money(it?.shippingInfo?.[0]?.shippingServiceCost?.[0]?.__value__);
      const url   = String(it?.viewItemURL?.[0] ?? "");
      const title = String(it?.title?.[0] ?? "");
      const listingType = String(it?.listingInfo?.[0]?.listingType?.[0] ?? "");
      const total = (Number.isFinite(price) ? price : NaN) + (Number.isFinite(ship) ? ship : 0);
      return { title, url, listingType, cur, price, ship: Number.isFinite(ship) ? ship : 0, total };
    })
    .filter(row =>
      Number.isFinite(row.total) &&
      row.cur === currency &&
      String(row.listingType).toUpperCase() === "FIXEDPRICE"
    );
  }

  async function fetchPartAny(partRaw: string) {
    const displayPart = titleCase(partRaw.trim() || "Part");
    const variants = expandKeywords(partRaw);
    let rows: any[] = [];

    // gather from multiple keyword variants
    for (const v of variants) {
      try {
        const set = await fetchEbaySet(v);
        rows = rows.concat(set);
      } catch { /* ignore variant errors */ }
    }

    // de-dupe by normalized title
    const deduped = rows.reduce((acc: any[], row) => {
      const key = norm(row.title);
      if (!acc.some(a => a.key === key)) acc.push({ key, ...row });
      return acc;
    }, []);

    const totals = deduped.map(r => r.total).sort((a, b) => a - b);
    const medTrim = trimmedMedian(totals, 0.20);
    const median  = Number.isFinite(medTrim) ? Math.round(medTrim) : 0;
    const p10     = totals.length ? Math.round(quantile(totals, 0.10)) : 0;
    const p90     = totals.length ? Math.round(quantile(totals, 0.90)) : 0;

    // pick up to 3 examples near the median
    const samples = deduped
      .filter(r => Math.abs(r.total - median) <= median * 0.15)
      .slice(0, 3)
      .map(r => ({ source: "eBay", link: r.url, price: Math.round(r.total) }));

    return {
      part: displayPart,            // keep the original name (beautified)
      median,
      p10,
      p90,
      count: deduped.length,
      samples,
      altLinks: {
        ebay: ebaySearchURL(regionTag, `${year} ${make} ${model} ${partRaw}`),
        rockauto: rockautoSearchURL(make, model, year, partRaw),
        autozone: autozoneSearchURL(make, model, year, partRaw),
        carid: caridSearchURL(make, model, year, partRaw),
      }
    };
  }

  const comps = [];
  for (const p of parts) {
    try {
      comps.push(await fetchPartAny(p));
    } catch {
      comps.push({
        part: titleCase(p || "Part"),
        median: 0, p10: 0, p90: 0, count: 0, samples: [],
        altLinks: {
          ebay: ebaySearchURL(regionTag, `${year} ${make} ${model} ${p}`),
          rockauto: rockautoSearchURL(make, model, year, p),
          autozone: autozoneSearchURL(make, model, year, p),
          carid: caridSearchURL(make, model, year, p),
        }
      });
    }
  }

  return NextResponse.json({
    ok: true,
    method: "ebay-finding",
    currency,
    comps
  });
}
