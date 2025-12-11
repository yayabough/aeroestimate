// app/api/dealers/route.ts
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Dealer = {
  id: string;
  name: string;
  city: string;
  distanceKm: number;
  laborRate: number;
  phone?: string;
  email?: string;
  isSponsor?: boolean;
};

const SAMPLE: Dealer[] = [
  { id: "mtl1", name: "Express Auto Body", city: "Montreal",  distanceKm: 3.1, laborRate: 102, phone: "+1-514-555-0123", email: "hello@expressbody.ca", isSponsor: true },
  { id: "mtl2", name: "Plateau Collision",  city: "Montreal",  distanceKm: 6.4, laborRate: 99,  phone: "+1-514-555-0456", email: "quote@plateaucollision.ca" },
  { id: "brs1", name: "Brossard Repair Co.",city: "Brossard",  distanceKm: 2.3, laborRate: 100, phone: "+1-450-555-0101", email: "info@brossardrepair.ca", isSponsor: true },
  { id: "tor1", name: "Queen St Bodyworks", city: "Toronto",   distanceKm: 4.2, laborRate: 118, phone: "+1-416-555-0033", email: "team@queenstbody.ca" },
  { id: "nyc1", name: "Hudson Collision",   city: "New York",  distanceKm: 2.8, laborRate: 149, phone: "+1-212-555-0789", email: "book@hudsoncollision.com" },
  { id: "sf1",  name: "SOMA Auto",          city: "San Francisco", distanceKm: 3.5, laborRate: 165, phone: "+1-415-555-0666", email: "service@somaauto.com", isSponsor: true },
];

function json(status: number, data: unknown) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const city = (url.searchParams.get("city") || "").trim();
  const total = Number(url.searchParams.get("total") || "");

  const list = SAMPLE
    .filter(d => !city || d.city.toLowerCase().startsWith(city.toLowerCase()))
    .sort((a, b) => (a.isSponsor === b.isSponsor) ? a.distanceKm - b.distanceKm : (a.isSponsor ? -1 : 1))
    .slice(0, 5);

  return json(200, { ok: true, city: city || null, askedTotal: isFinite(total) ? total : null, dealers: list });
}
