// app/api/auth/request-code/route.ts
import { NextResponse } from "next/server";
import { supabaseAdmin } from "lib/supabaseAdmin";
import { sendLoginCodeEmail } from "lib/email";

export async function POST(req: Request) {
  if (!supabaseAdmin) {
    return NextResponse.json(
      { ok: false, error: "Supabase admin client is not configured" },
      { status: 500 }
    );
  }

  try {
    const body = await req.json();

    let email = String(body.email || "").trim().toLowerCase();
    const userId = body.user_id ? String(body.user_id) : null;

    if (!email) {
      return NextResponse.json(
        { ok: false, error: "missing_email" },
        { status: 400 }
      );
    }

    // ⚠️ Pour simplifier on suppose que le frontend envoie toujours user_id
    if (!userId) {
      return NextResponse.json(
        { ok: false, error: "missing_user_id" },
        { status: 400 }
      );
    }

    // 6 digits
    const code = String(Math.floor(100000 + Math.random() * 900000));

    // expiration dans 10 minutes
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // 💾 Enregistrer le code directement sur ae_users (OPTION B)
    const { error } = await supabaseAdmin
      .from("ae_users")
      .upsert(
        {
          id: userId,
          email,
          email_verified: false,
          login_code: code,
          login_code_expires_at: expiresAt,
        },
        { onConflict: "id" }
      );

    if (error) throw error;

    // ✉️ Envoyer l’email via Resend
    await sendLoginCodeEmail(email, code);

    return NextResponse.json({ ok: true });
  } catch (e: any) {
    console.error("request-code error", e);
    return NextResponse.json(
      { ok: false, error: String(e?.message || e) },
      { status: 500 }
    );
  }
}
