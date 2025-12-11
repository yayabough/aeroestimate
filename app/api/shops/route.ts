import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function haversine(lat1:number, lon1:number, lat2:number, lon2:number) {
  const R = 6371e3, toRad = (d:number)=>d*Math.PI/180;
  const dLat = toRad(lat2-lat1), dLon = toRad(lon2-lon1);
  const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2;
  return R*2*Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

async function geocodeCity(city:string) {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (key) {
    const u = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(city)}&key=${key}`;
    const j = await fetch(u).then(r=>r.json()).catch(()=>null);
    const loc = j?.results?.[0]?.geometry?.location;
    if (loc) return { lat: loc.lat, lon: loc.lng };
  }
  const g = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(city)}&limit=1`, {
    headers:{ "User-Agent":"AeroEstimate/shops" }
  }).then(r=>r.json()).catch(()=>[]);
  if (Array.isArray(g) && g[0]) return { lat:+g[0].lat, lon:+g[0].lon };
  return null;
}

async function extractEmail(website?:string): Promise<string|null> {
  if (!website || !/^https?:\/\//.test(website)) return null;
  const candidates = [website, website.replace(/\/$/,"")+"/contact", website.replace(/\/$/,"")+"/contact-us"];
  for (const u of candidates) {
    try {
      const html = await fetch(u, { headers:{ "User-Agent":"AeroEstimate/email-crawler" } }).then(r=>r.text());
      const mailto = html.match(/mailto:([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i)?.[1];
      if (mailto) return mailto;
      const plain = html.replace(/</g,"\n<").match(/[\w._%+-]+@[\w.-]+\.[A-Za-z]{2,}/);
      if (plain) return plain[0];
    } catch { /* ignore */ }
  }
  return null;
}

async function googleNearby(lat:number, lon:number, radiusMeters:number) {
  const key = process.env.GOOGLE_MAPS_API_KEY!;
  const base = "https://maps.googleapis.com/maps/api/place";
  const nearby = await fetch(`${base}/nearbysearch/json?location=${lat},${lon}&radius=${radiusMeters}&type=car_repair&key=${key}`).then(r=>r.json());
  const results = (nearby?.results||[]).slice(0,20);
  const out:any[] = [];
  for (const r of results) {
    try {
      const fields = ["name","geometry/location","formatted_address","formatted_phone_number","website","url"].join(",");
      const det = await fetch(`${base}/details/json?place_id=${r.place_id}&fields=${fields}&key=${key}`).then(x=>x.json());
      const res = det?.result; if (!res) continue;
      const loc = res.geometry?.location || r.geometry?.location;
      const email = await extractEmail(res.website || undefined);
      out.push({
        id: r.place_id, name: res.name || r.name,
        lat: loc.lat, lon: loc.lng,
        address: res.formatted_address || "",
        phone: res.formatted_phone_number || r.vicinity || "",
        email: email || null, website: res.website || null,
        placeUrl: res.url || null, source: "google"
      });
    } catch {}
  }
  return out;
}

async function osmNearby(lat:number, lon:number, radiusMeters:number) {
  const overpassQL = `
    [out:json][timeout:25];
    (
      node["shop"="car_repair"](around:${radiusMeters},${lat},${lon});
      node["amenity"="car_repair"](around:${radiusMeters},${lat},${lon});
      way["shop"="car_repair"](around:${radiusMeters},${lat},${lon});
      way["amenity"="car_repair"](around:${radiusMeters},${lat},${lon});
    );
    out center tags;`;
  const j = await fetch("https://overpass-api.de/api/interpreter", {
    method:"POST", headers:{ "Content-Type":"application/x-www-form-urlencoded", "User-Agent":"AeroEstimate/shops" },
    body:new URLSearchParams({ data: overpassQL })
  }).then(r=>r.json());
  const els:any[] = j?.elements || [];
  return els.map(el=>{
    const c = el.center || { lat: el.lat, lon: el.lon }, t = el.tags || {};
    return {
      id:String(el.id), name: t.name || "Auto shop",
      lat:c.lat, lon:c.lon,
      address:[t["addr:housenumber"],t["addr:street"],t["addr:city"],t["addr:postcode"]].filter(Boolean).join(" "),
      phone:t["contact:phone"]||t.phone||"", email:t["contact:email"]||t.email||null,
      website:t["contact:website"]||t.website||null, placeUrl:null, source:"osm"
    };
  });
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const city = url.searchParams.get("city") || "";
    const lat  = url.searchParams.get("lat");
    const lon  = url.searchParams.get("lon");
    const radiusKm = Math.min(Math.max(Number(url.searchParams.get("radiusKm") || "10"), 1), 10);
    const rMeters = radiusKm * 1000;

    let clat = Number(lat), clon = Number(lon);
    if (!(Number.isFinite(clat) && Number.isFinite(clon))) {
      if (!city) return Response.json({ ok:false, error:"missing lat/lon or city" }, { status:400 });
      const g = await geocodeCity(city);
      if (!g) return Response.json({ ok:false, error:"geocode_failed" }, { status:400 });
      clat = g.lat; clon = g.lon;
    }

    let shops:any[] = [];
    if (process.env.GOOGLE_MAPS_API_KEY) shops = await googleNearby(clat, clon, rMeters);
    else shops = await osmNearby(clat, clon, rMeters);

    const withDist = shops.map(s=>({ ...s, distanceKm:+(haversine(clat,clon,s.lat,s.lon)/1000).toFixed(2) }))
      .filter(s=>s.distanceKm<=radiusKm).sort((a,b)=>a.distanceKm-b.distanceKm).slice(0,10);

    return Response.json({ ok:true, center:{ lat:clat, lon:clon }, shops: withDist });
  } catch (e:any) {
    return Response.json({ ok:false, error:e?.message||"shops_failed" }, { status:500 });
  }
}
