import { NextResponse } from "next/server";

const CACHE = new Map<string, { ts: number; data: any }>();
const TTL = 24 * 60 * 60 * 1000;

async function cached(url: string) {
  const hit = CACHE.get(url);
  const now = Date.now();
  if (hit && now - hit.ts < TTL) return hit.data;
  const r = await fetch(url, { next: { revalidate: 86400 } });
  const data = await r.json();
  CACHE.set(url, { ts: now, data });
  return data;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const year  = searchParams.get("year");
  const make  = searchParams.get("make");
  const model = searchParams.get("model");

  // 1) Liste des makes (option: filtrer par year)
  if (!make && !model) {
    if (year) {
      const d = await cached(`https://vpic.nhtsa.dot.gov/api/vehicles/GetMakesForVehicleModelYear/${encodeURIComponent(year)}?format=json`);
      const makes = (d.Results || []).map((r:any)=>r.Make_Name).filter(Boolean).sort();
      return NextResponse.json({ makes });
    }
    const d = await cached(`https://vpic.nhtsa.dot.gov/api/vehicles/getallmakes?format=json`);
    const makes = (d.Results || []).map((r:any)=>r.Make_Name).filter(Boolean).sort();
    return NextResponse.json({ makes });
  }

  // 2) Liste des models pour make (+option year)
  if (make && !model) {
    if (year) {
      const d = await cached(`https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeYear/make/${encodeURIComponent(make)}/modelyear/${encodeURIComponent(year)}?format=json`);
      const models = (d.Results || []).map((r:any)=>r.Model_Name).filter(Boolean).sort();
      return NextResponse.json({ models });
    }
    const d = await cached(`https://vpic.nhtsa.dot.gov/api/vehicles/getmodelsformake/${encodeURIComponent(make)}?format=json`);
    const models = (d.Results || []).map((r:any)=>r.Model_Name).filter(Boolean).sort();
    return NextResponse.json({ models });
  }

  // 3) Years dispo pour un couple make+model (lookup heuristique)
  if (make && model) {
    const current = new Date().getFullYear();
    const years:number[] = [];
    for (let y = current; y >= current - 25; y--) {
      const d = await cached(`https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeYear/make/${encodeURIComponent(make)}/modelyear/${y}?format=json`);
      const names = (d.Results || []).map((r:any)=>String(r.Model_Name||"").toLowerCase());
      if (names.includes(model.toLowerCase())) years.push(y);
    }
    return NextResponse.json({ years });
  }

  return NextResponse.json({ error:"bad query" }, { status: 400 });
}
