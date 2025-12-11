import { NextResponse } from "next/server";
import { supabaseAdmin } from "lib/supabaseAdmin";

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
    let code = String(body.code || "").trim();

    if (!email || !/^\d{6}$/.test(code)) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();

    const { data: rows, error } = await supabaseAdmin
      .from("ae_users")
      .select(
        "id, credits, pass_unlimited, email, login_code, login_code_expires_at"
      )
      .eq("email", email)
      .eq("login_code", code)
      .gte("login_code_expires_at", nowIso)
      .limit(1);

    if (error) throw error;

    const account = rows?.[0];
    if (!account) {
      return NextResponse.json(
        { ok: false, error: "invalid_code" },
        { status: 400 }
      );
    }

    const { error: updErr } = await supabaseAdmin
      .from("ae_users")
      .update({
        login_code: null,
        login_code_expires_at: null,
        email_verified: true,
      })
      .eq("id", account.id);

    if (updErr) throw updErr;

    return NextResponse.json({
      ok: true,
      user_id: account.id,
      credits: Number(account.credits || 0),
      pass_unlimited: !!account.pass_unlimited,
      email: account.email,
    });
  } catch (e: any) {
    console.error("verify-code error", e);
    return NextResponse.json(
      { ok: false, error: String(e?.message || e) },
      { status: 500 }
    );
  }
}
