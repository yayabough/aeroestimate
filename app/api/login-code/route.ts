import { NextResponse } from "next/server";
import { supabaseAdmin } from "lib/supabaseAdmin";
import { sendLoginCodeEmail } from "lib/email";

export async function POST(req: Request) {
  if (!supabaseAdmin) {
    return NextResponse.json(
      { ok: false, error: "Supabase not configured" },
      { status: 500 }
    );
  }

  try {
    const body = await req.json();

    let email = String(body.email || "").trim().toLowerCase();
    const currentUserId = body.user_id ? String(body.user_id) : null;

    if (!email) {
      return NextResponse.json(
        { ok: false, error: "missing email" },
        { status: 400 }
      );
    }
    if (!currentUserId) {
      return NextResponse.json(
        { ok: false, error: "missing current_user_id" },
        { status: 400 }
      );
    }

    // 🔢 6-digit code
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // 1️⃣ Chercher tous les comptes avec cet email (ex : celui qui a les crédits)
    const { data: existingRows, error: emailErr } = await supabaseAdmin
      .from("ae_users")
      .select("id, credits, pass_unlimited")
      .eq("email", email);

    if (emailErr) throw emailErr;

    // choisir le compte avec le PLUS de crédits (ou le current_user_id si aucun)
    let targetId = currentUserId;
    if (existingRows && existingRows.length > 0) {
      const best = existingRows.reduce((best, row) => {
        const c = Number(row.credits || 0);
        const bestC = Number(best.credits || 0);
        return c > bestC ? row : best;
      }, existingRows[0]);
      targetId = best.id;
    }

    // 2️⃣ Sauvegarder code + expiration + email sur CE compte
    const { error: upsertErr } = await supabaseAdmin
      .from("ae_users")
      .upsert(
        {
          id: targetId,
          email,
          login_code: code,
          login_code_expires_at: expiresAt,
        },
        { onConflict: "id" }
      );

    if (upsertErr) throw upsertErr;

    // 3️⃣ Envoyer l’email
    await sendLoginCodeEmail(email, code);

    const isDev =
      process.env.NODE_ENV !== "production" ||
      process.env.NEXT_PUBLIC_ENV === "dev";

    return NextResponse.json({
      ok: true,
      sent: true,
      dev_code: isDev ? code : undefined,
    });
  } catch (e: any) {
    console.error("login-code error", e);
    return NextResponse.json(
      { ok: false, error: String(e?.message || e) },
      { status: 500 }
    );
  }
}
