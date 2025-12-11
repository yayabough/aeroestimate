// app/api/evidence/route.ts
import { NextResponse } from "next/server";
import { p10p50p90 } from "@/utils/stats";
import type { EvidenceItem, IssueEvidence, EvidenceResponse } from "@/types/evidence";
import { fetchPartsStrict, type StrictFilter, type Region } from "@/vendors/partsSearch";
import { fetchServiceCosts } from "@/vendors/serviceCosts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FX_USD_CAD = 1.35 as const;
const FX = { "USD->CAD": FX_USD_CAD, "CAD->USD": +(1/FX_USD_CAD).toFixed(6) } as const;
function convert(n:number, from:"USD"|"CAD", to:"USD"|"CAD"){ if(from===to) return n; const k = from==="USD"?FX["USD->CAD"]:FX["CAD->USD"]; return +(n*k).toFixed(2); }
function castToCurrency(item:EvidenceItem, target:"USD"|"CAD"):EvidenceItem {
  return item.currency===target ? item : { ...item,
    currency: target,
    price: convert(item.price, item.currency, target),
    shipping: convert(item.shipping, item.currency, target),
    total: convert(item.total, item.currency, target)
  };
}
function dedupeByUrlTitle(items: EvidenceItem[]) {
  const seen = new Set<string>();
  return items.filter(i => { const k=(i.url+"|"+i.title).toLowerCase(); if(seen.has(k)) return false; seen.add(k); return true; });
}
function mean(xs:number[]){return xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:0;}
function confidence(count:number, fitAvg:number, p10:number, p50:number, p90:number):"low"|"med"|"high"{
  const spread = p50>0 ? (p90-p10)/p50 : 999;
  if (count>=16 && fitAvg>=0.50 && spread<=0.65) return "high";
  if (count>= 6 && fitAvg>=0.35 && spread<=1.05) return "med";
  return "low";
}

// simple intent → strict filter
function detectStrictFilter(words: string[]): StrictFilter | undefined {
  const blob = words.join(" ").toLowerCase();

  // Windshield
  if (/\b(windshield|windscreen|pare[-\s]?brise)\b/.test(blob)) {
    return {
      includeAny: ["windshield","windscreen","pare-brise","front glass"],
      excludeAny: ["wiper","washer","fluid","tint","visor","defroster","mirror","rain sensor","molding","gasket","seal","repair kit","chip","polish","rear","back","side","quarter","back glass"],
    };
  }
  // Hood
  if (/\b(hood|bonnet)\b/.test(blob)) {
    return { includeAny: ["hood","bonnet"], excludeAny: ["latch","hinge","insulator","emblem","scoop","protector","bra","deflector"] };
  }
  // Fallback: no extra filtering
  return undefined;
}

const QUERY_CACHE = new Map<string, EvidenceItem[]>();

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      year, make, model,
      city,
      currency = body.currency || (body.region === "CA" ? "CAD" : "USD"),
      region = (body.region || (currency === "CAD" ? "CA" : "US")) as Region,
      cityRate = body.cityRate || 0,
      issues = [] as Array<{ issueId: string; hypothesis?: string; keywords: string[] }>
    } = body || {};

    const SERP_KEY = process.env.SERPAPI_API_KEY;
    if (!SERP_KEY) {
      return NextResponse.json({ ok:false, error:"Missing SERPAPI_API_KEY" } satisfies EvidenceResponse, { status:500 });
    }

    const buildKeywords = (words: string[]) => {
      const base = [year, make, model].filter(Boolean).join(" ");
      const k = Array.from(new Set(
        words.flatMap(w => [w, w.replace(/-/g," "), w.replace(/\bcover\b/i,"bumper cover")])
            .map(s=>s.trim()).filter(Boolean)
      )).join(" ");
      return `${base} ${k}`.trim();
    };

    const issuesOut: IssueEvidence[] = [];
    const clusterNames = ["OE","Aftermarket","Used","Materials"] as const;

    for (const issue of issues) {
      const hyp = issue.hypothesis || issue.keywords.join(" ");
      const kw = buildKeywords(issue.keywords);
      const filter = detectStrictFilter(issue.keywords);

      const cacheKey = `${region}|${kw}|parts`;
      const parts: EvidenceItem[] = QUERY_CACHE.has(cacheKey)
        ? QUERY_CACHE.get(cacheKey)!
        : await fetchPartsStrict({
            apiKey: SERP_KEY, keywords: kw, region, year, make, model, max: 80, intentFilter: filter
          }).then(r => (QUERY_CACHE.set(cacheKey, r), r));

      const serviceQueries = [
        `${year||""} ${make||""} ${model||""} ${issue.keywords.join(" ")} replacement cost`,
        `${make||""} ${model||""} ${issue.keywords.join(" ")} price`,
        city ? `${city} ${issue.keywords.join(" ")} cost` : ""
      ].filter(Boolean) as string[];

      const svcKey = `${region}|${serviceQueries.join("|")}|svc`;
      const serviceComps: EvidenceItem[] = QUERY_CACHE.has(svcKey)
        ? QUERY_CACHE.get(svcKey)!
        : await fetchServiceCosts({
            apiKey: SERP_KEY, queries: serviceQueries, region, max: 12, intentFilter: filter
          }).then(r => (QUERY_CACHE.set(svcKey, r), r));

      // normalize currency + basic filtering
      let all: EvidenceItem[] = [...parts, ...serviceComps]
        .map(i => castToCurrency(i, currency))
        .filter(i => Number.isFinite(i.total));

      all = dedupeByUrlTitle(all);
      if (all.length > 40) all = all.filter(i => i.fitmentScore >= 0.15);

      const byCluster: Record<"OE"|"Aftermarket"|"Used"|"Materials", EvidenceItem[]> =
        { OE:[], Aftermarket:[], Used:[], Materials:[] };
      for (const it of all) byCluster[(it.condition as any) || "Aftermarket"].push(it);

      const partsOut = clusterNames.map(cluster => {
        const items = (byCluster[cluster] || []).slice().sort((a,b)=>b.fitmentScore - a.fitmentScore);
        const totals = items.map(i => i.total);
        const s = p10p50p90(totals);
        const fitAvg = mean(items.slice(0, Math.min(items.length, 10)).map(i => i.fitmentScore));
        const conf = confidence(s.count, fitAvg, s.p10, s.p50, s.p90);
        return {
          cluster,
          p10: s.p10, p50: s.p50, p90: s.p90, count: s.count,
          confidence: conf,
          items: items.slice(0, 12),
        };
      });

      issuesOut.push({
        issueId: issue.issueId,
        hypothesis: hyp,
        parts: partsOut,
        labor: { p10: 0, p50: 0, p90: 0, unit: "hours", cityRate: cityRate || 0, sources: [] },
        notes: city ? [`Region: ${city}`] : undefined
      });
    }

    return NextResponse.json({ ok:true, currency, issues: issuesOut } satisfies EvidenceResponse);
  } catch (e:any) {
    return NextResponse.json({ ok:false, error: e?.message || "evidence_failed" } satisfies EvidenceResponse, { status:500 });
  }
}

export async function GET() {
  return NextResponse.json({ ok:false, error:"Method Not Allowed" } satisfies EvidenceResponse, { status:405 });
}
