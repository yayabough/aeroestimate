import { NextResponse } from "next/server";
import { stripe } from "lib/stripe";
import { supabaseAdmin } from "lib/supabaseAdmin";

export async function POST(req: Request) {
  // 🛑 Garde Stripe
  if (!stripe) {
    return NextResponse.json(
      { ok: false, error: "Stripe is not configured on the server" },
      { status: 500 }
    );
  }

  // 🛑 Garde Supabase
  if (!supabaseAdmin) {
    return NextResponse.json(
      { ok: false, error: "Supabase admin client is not configured on the server" },
      { status: 500 }
    );
  }

  try {
    const { session_id } = await req.json();
    if (!session_id) {
      return NextResponse.json(
        { ok: false, error: "missing session_id" },
        { status: 400 }
      );
    }

    const session = await stripe.checkout.sessions.retrieve(session_id);

    if (!session) {
      return NextResponse.json(
        { ok: false, error: "session not found" },
        { status: 404 }
      );
    }
    if (session.payment_status !== "paid") {
      return NextResponse.json(
        {
          ok: false,
          error: "not paid",
          payment_status: session.payment_status,
        },
        { status: 409 }
      );
    }

    const userId = String(
      session.metadata?.user_id || session.client_reference_id || ""
    );

    if (!userId) {
      return NextResponse.json(
        { ok: false, error: "missing user id in session" },
        { status: 400 }
      );
    }

    // 🆕 Récupérer l'email Stripe si dispo et le lier au compte
    const stripeEmail =
      (session.customer_details?.email as string | null) ||
      (session.customer_email as string | null) ||
      null;

    if (stripeEmail && supabaseAdmin) {
      try {
        await supabaseAdmin
          .from("ae_users")
          .upsert(
            {
              id: userId,
              email: stripeEmail.toLowerCase(),
            },
            { onConflict: "id" }
          );
      } catch {
        // silencieux : la fusion sera gérée par /identity et /verify-code
      }
    }

    const qty = Math.max(1, Number(session.metadata?.qty || 1));
    const product = (session.metadata?.product === "video"
      ? "video"
      : "photo") as "photo" | "video";

    // 👉 Ici on est sûr que supabaseAdmin n'est plus null
    let credited = qty;

    try {
      const { error } = await supabaseAdmin!.rpc("add_credits_to_user", {
        p_user_id: userId,
        p_delta: qty,
      });
      if (error) throw error;
    } catch {
      const { data: row, error: upsertErr } = await supabaseAdmin!
        .from("ae_users")
        .upsert({ id: userId }, { onConflict: "id" })
        .select("credits")
        .single();
      if (upsertErr) throw upsertErr;

      const current = Number(row?.credits || 0);
      const { error: updErr } = await supabaseAdmin!
        .from("ae_users")
        .update({ credits: current + qty })
        .eq("id", userId);
      if (updErr) throw updErr;
    }

    return NextResponse.json({
      ok: true,
      user_id: userId,
      product,
      qty,
      credited,
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: String(e?.message || e) },
      { status: 500 }
    );
  }
}
