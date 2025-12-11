// src/vendors/ebayFinding.ts
import type { EvidenceItem } from "@/types/evidence";
type Region = "US" | "CA";

function fitmentScore(title: string, year?: number, make?: string, model?: string) {
  const t = (title||"").toLowerCase();
  let s = 0;
  if (year && t.includes(String(year))) s += 0.25;
  if (make && t.includes((make||"").toLowerCase())) s += 0.35;
  if (model && t.includes((model||"").toLowerCase())) s += 0.25;
  if (/\boem\b|\bgenuine\b|\bdealer\b|\bfactory\b/.test(t)) s += 0.15;
  return Math.max(0, Math.min(1, s));
}
function inferConditionCluster(title: string, ebayCondition?: string): "OE"|"Aftermarket"|"Used" {
  const t = (title||"").toLowerCase();
  if (/used|pre[-\s]?owned|take[-\s]?off/.test(t) || ebayCondition?.toLowerCase()==="used") return "Used";
  if (/\boem\b|\bgenuine\b|\bdealer\b|\bfactory\b|\boe\b/.test(t)) return "OE";
  return "Aftermarket";
}

// Expand FR/EN keywords & strip action verbs
function expandKeywords(keywords: string) {
  const k = (keywords||"").toLowerCase()
    .replace(/\b(replace|repair|adjust|realign|reclip|fix|tab|trim|paint|repaint)\b/g, " ");
  // windshield synonyms
  if (/\b(windshield|pare[-\s]?brise|windscreen)\b/.test(k)) {
    return k + " windshield windscreen pare-brise glass front glass";
  }
  return k;
}

async function callFinding(appId: string, region: Region, rawKeywords: string, wantUsed: boolean, max: number) {
  const GLOBAL_ID = region === "CA" ? "EBAY-ENCA" : "EBAY-US";
  const params = new URLSearchParams({
    "OPERATION-NAME": "findItemsByKeywords",
    "SERVICE-VERSION": "1.13.0",
    "SECURITY-APPNAME": appId,
    "RESPONSE-DATA-FORMAT": "JSON",
    "REST-PAYLOAD": "true",
    "GLOBAL-ID": GLOBAL_ID,
    "keywords": expandKeywords(rawKeywords),
    "categoryId": "6030", // Car & Truck Parts
    "paginationInput.entriesPerPage": String(Math.min(100, Math.max(10, max))),
    "outputSelector(0)": "SellerInfo",
    "outputSelector(1)": "ShippingInfo",
    "itemFilter(0).name": "ListingType",
    "itemFilter(0).value(0)": "FixedPrice",
  });
  params.set("itemFilter(1).name", "Condition");
  params.set("itemFilter(1).value(0)", wantUsed ? "Used" : "New");

  const url = `https://svcs.ebay.com/services/search/FindingService/v1?${params.toString()}`;
  const r = await fetch(url, { headers: { "Accept": "application/json" } });
  if (!r.ok) return [];
  const j = await r.json();
  return j?.findItemsByKeywordsResponse?.[0]?.searchResult?.[0]?.item || [];
}

export async function fetchEbayFinding({
  appId, keywords, region, wantUsed, year, make, model, max = 100
}: {
  appId: string; keywords: string; region: Region; wantUsed?: boolean;
  year?: number; make?: string; model?: string; max?: number;
}): Promise<EvidenceItem[]> {
  // Try full query first; if empty, retry with a *lenient* query (drops MMY clutter)
  const first = await callFinding(appId, region, keywords, !!wantUsed, max);
  const items = first.length ? first
    : await callFinding(
        appId,
        region,
        keywords.replace(/\b(19|20)\d{2}\b|\b[a-z]+\b(?=\s+[a-z]+\s+\d{4})/gi, "").trim(),
        !!wantUsed,
        max
      );

  const out: EvidenceItem[] = [];
  for (const it of items) {
    const title = it?.title?.[0] || "";
    const viewUrl = it?.viewItemURL?.[0] || "";
    const cur = it?.sellingStatus?.[0]?.convertedCurrentPrice?.[0]?.['@currencyId']
             || it?.sellingStatus?.[0]?.currentPrice?.[0]?.['@currencyId']
             || (region === "CA" ? "CAD" : "USD");
    const priceNum = +(it?.sellingStatus?.[0]?.convertedCurrentPrice?.[0]?.__value__
                    ?? it?.sellingStatus?.[0]?.currentPrice?.[0]?.__value__ ?? 0);
    const ship = +(it?.shippingInfo?.[0]?.shippingServiceCost?.[0]?.__value__ ?? 0);
    const cond = it?.condition?.[0]?.conditionDisplayName?.[0] || "";
    const cluster = inferConditionCluster(title, cond);
    const score = fitmentScore(title, year, make, model);

    if (!title || !viewUrl || !Number.isFinite(priceNum)) continue;

    out.push({
      vendor: "eBay",
      url: viewUrl,
      title,
      currency: cur === "CAD" || cur === "USD" ? cur : (region === "CA" ? "CAD" : "USD"),
      price: +priceNum.toFixed(2),
      shipping: +ship.toFixed(2),
      total: +(priceNum + ship).toFixed(2),
      condition: cluster,
      oemPN: undefined,
      fitmentScore: score
    });
  }
  return out;
}
