// /lib/ebay.ts
const EBAY_OAUTH_URL = "https://api.ebay.com/identity/v1/oauth2/token";
const EBAY_BROWSE = "https://api.ebay.com/buy/browse/v1";
const MARKETPLACE = process.env.EBAY_MARKETPLACE_ID || "EBAY_CA"; // CAD in Canada

let cachedToken: { token: string; exp: number } | null = null;

function b64(s: string) {
  return Buffer.from(s).toString("base64");
}

export async function getAppToken() {
  const now = Date.now();
  if (cachedToken && now < cachedToken.exp - 60_000) return cachedToken.token;

  const cid = process.env.EBAY_CLIENT_ID!;
  const secret = process.env.EBAY_CLIENT_SECRET!;
  const auth = b64(`${cid}:${secret}`);

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    scope: "https://api.ebay.com/oauth/api_scope",
  });

  const r = await fetch(EBAY_OAUTH_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!r.ok) throw new Error(`eBay oauth failed: ${r.status} ${await r.text()}`);
  const j = await r.json();
  cachedToken = { token: j.access_token, exp: now + (j.expires_in || 7200) * 1000 };
  return cachedToken.token;
}

export type EbayItem = {
  title: string;
  itemWebUrl: string;
  price?: { value: string; currency: string };
  seller?: { username?: string };
};

type SearchOpts = {
  make: string;
  model: string;
  year: number;
  part: string;       // e.g. "fender", "headlight assembly"
  limit?: number;
};

export async function searchMMY({ make, model, year, part, limit = 20 }: SearchOpts) {
  const token = await getAppToken();
  const params = new URLSearchParams();
  // Text query includes MMY + part name
  params.set("q", `${year} ${make} ${model} ${part}`);
  params.set("limit", String(limit));
  // Fitment/compatibility filter (will narrow to parts that claim this MMY)
  // If a category is needed later, add &category_ids=... (see eBay category list)
  params.set("filter", `compatibility%7BMake:${encodeURIComponent(make)},Model:${encodeURIComponent(model)},Year:%22${year}%22%7D`);

  const url = `${EBAY_BROWSE}/item_summary/search?${params.toString()}`;

  // Try with compatibility filter first; if API rejects for unsupported category,
  // we retry without the filter as a fallback.
  const doFetch = async (u: string) => {
    const r = await fetch(u, {
      headers: {
        Authorization: `Bearer ${token}`,
        "X-EBAY-C-MARKETPLACE-ID": MARKETPLACE, // EBAY_CA -> CAD
      },
    });
    return r;
  };

  let r = await doFetch(url);
  if (!r.ok) {
    // fallback without the compatibility filter
    const params2 = new URLSearchParams();
    params2.set("q", `${year} ${make} ${model} ${part}`);
    params2.set("limit", String(limit));
    r = await doFetch(`${EBAY_BROWSE}/item_summary/search?${params2.toString()}`);
  }
  if (!r.ok) throw new Error(`eBay search failed: ${r.status} ${await r.text()}`);
  const j = await r.json();

  const items: EbayItem[] = (j.itemSummaries || []).map((it: any) => ({
    title: it.title,
    itemWebUrl: it.itemWebUrl,
    price: it.price,
    seller: it.seller,
  }));
  return items;
}
