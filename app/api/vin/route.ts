// app/api/vin/route.ts
import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const vin = req.nextUrl.searchParams.get("vin");
  if (!vin) {
    return new Response(JSON.stringify({ ok:false, error:"vin required" }), {
      status: 400, headers:{ "Content-Type":"application/json" }
    });
  }

  try {
    const r = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVin/${encodeURIComponent(vin)}?format=json`);
    const d = await r.json();
    const results = d?.Results || [];

    const make = results.find((x:any)=>x.Variable==="Make")?.Value || "";
    const model = results.find((x:any)=>x.Variable==="Model")?.Value || "";
    const year = results.find((x:any)=>x.Variable==="Model Year")?.Value || "";

    return new Response(JSON.stringify({ ok:true, make, model, year: year?Number(year):undefined }), {
      status:200, headers:{ "Content-Type":"application/json" }
    });
  } catch(e:any) {
    return new Response(JSON.stringify({ ok:false, error:e.message }), { status:500, headers:{ "Content-Type":"application/json" } });
  }
}
