export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const lat = Number(searchParams.get("lat"));
    const lon = Number(searchParams.get("lon"));
    const radius = Number(searchParams.get("r") || 10000); // meters

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return new Response(JSON.stringify({ error: "BAD_REQUEST", details: "lat/lon required" }), { status: 400 });
    }

    // Overpass: shop=car around radius — typical for car dealerships
    const query = `
      [out:json][timeout:25];
      (
        node["shop"="car"](around:${radius},${lat},${lon});
        way["shop"="car"](around:${radius},${lat},${lon});
        relation["shop"="car"](around:${radius},${lat},${lon});
      );
      out center 30;
    `.trim();

    const overpass = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
      body: new URLSearchParams({ data: query }),
      // Overpass can be slow — bump timeout via Next config if needed
      cache: "no-store"
    });

    if (!overpass.ok) {
      return new Response(JSON.stringify({ error: "OVERPASS_FAIL", status: overpass.status }), { status: 502 });
    }

    const data = await overpass.json();
    const items = Array.isArray(data?.elements) ? data.elements : [];

    const dealers = items.map((el: any) => {
      const name = el.tags?.name || "Car dealership";
      const phone = el.tags?.phone || el.tags?.contact_phone || null;
      const brand = el.tags?.brand || el.tags?.make || null;
      const center = el.center || { lat: el.lat, lon: el.lon };
      const addr = [
        el.tags?.["addr:housenumber"], el.tags?.["addr:street"], el.tags?.["addr:city"]
      ].filter(Boolean).join(" ");
      return {
        id: `${el.type}/${el.id}`,
        name, brand, phone,
        lat: center?.lat, lon: center?.lon,
        address: addr || null
      };
    }).filter((d: any) => Number.isFinite(d.lat) && Number.isFinite(d.lon));

    return new Response(JSON.stringify({ dealers }), { headers: { "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("dealers route error:", e);
    return new Response(JSON.stringify({ error: "DEALERS_FAIL", details: e?.message || String(e) }), { status: 500 });
  }
}
