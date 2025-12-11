// app/api/checkout/route.ts
import { NextResponse } from "next/server";
import { stripe } from "lib/stripe";

const PRICE_MAP = {
  photo: {
    "1": process.env.PRICE_PHOTO_1!,
    "3": process.env.PRICE_PHOTO_3!,
    "6": process.env.PRICE_PHOTO_6!,
  },
  video: {
    "1": process.env.PRICE_VIDEO_1!,
    "3": process.env.PRICE_VIDEO_3!,
    "6": process.env.PRICE_VIDEO_6!,
  },
} as const;

// helper: append query safely even if path already has ?... or #...
function withQuery(path: string, qs: string) {
  const [p, hash = ""] = path.split("#");
  const sep = p.includes("?") ? "&" : "?";
  return `${p}${sep}${qs}${hash ? `#${hash}` : ""}`;
}

export async function POST(req: Request) {
  // 🔴 IMPORTANT : garde Stripe pour Vercel
  if (!stripe) {
    return NextResponse.json(
      { ok: false, error: "Stripe is not configured on the server" },
      { status: 500 }
    );
  }

  try {
    const { product, qty, user_id, redirect } = await req.json();
    if (!user_id) {
      return NextResponse.json(
        { ok: false, error: "missing user_id" },
        { status: 400 }
      );
    }

    const kind = (product === "video" ? "video" : "photo") as "photo" | "video";
    const q = String(Number(qty || 1) as 1 | 3 | 6);
    const price = (PRICE_MAP as any)[kind]?.[q];
    if (!price) {
      return NextResponse.json(
        { ok: false, error: "bad product/qty" },
        { status: 400 }
      );
    }

    const origin = (
      process.env.NEXT_PUBLIC_SITE_URL ||
      req.headers.get("origin") ||
      "http://localhost:3000"
    ).replace(/\/$/, "");

    // only accept internal redirects
    const redir =
      typeof redirect === "string" && redirect.startsWith("/")
        ? redirect
        : "/analyze";

    // include session_id so we can credit on return (no webhook needed)
    const successUrl = `${origin}${withQuery(
      redir,
      "success=1&session_id={CHECKOUT_SESSION_ID}"
    )}`;
    const cancelUrl = `${origin}${withQuery(redir, "canceled=1")}`;

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [{ price, quantity: 1 }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      client_reference_id: user_id,
      metadata: { user_id, product: kind, qty: q, redirect: redir },
      allow_promotion_codes: true,
    });

    return NextResponse.json({ ok: true, url: session.url });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: String(e?.message || e) },
      { status: 500 }
    );
  }
}
