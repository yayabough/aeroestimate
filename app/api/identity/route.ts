import { NextResponse } from "next/server";
import { supabaseAdmin } from "lib/supabaseAdmin";

export async function POST(req: Request) {
  if (!supabaseAdmin) {
    return NextResponse.json(
      { ok: false, error: "Supabase admin not configured" },
      { status: 500 }
    );
  }

  try {
    const { user_id, email } = await req.json();
    if (!user_id) {
      return NextResponse.json(
        { ok: false, error: "missing user_id" },
        { status: 400 }
      );
    }
    if (!email || !String(email).includes("@")) {
      return NextResponse.json(
        { ok: false, error: "invalid email" },
        { status: 400 }
      );
    }

    const emailNorm = String(email).trim().toLowerCase();

    const { data: byEmail, error: emailErr } = await supabaseAdmin
      .from("ae_users")
      .select("id, credits, pass_unlimited")
      .eq("email", emailNorm);

    if (emailErr) throw emailErr;

    let canonicalId = user_id;
    let credits = 0;
    let pass_unlimited = false;

    if (byEmail && byEmail.length > 0) {
      const row = byEmail[0];
      canonicalId = String(row.id);
      credits = Number(row.credits || 0);
      pass_unlimited = !!row.pass_unlimited;

      if (canonicalId !== String(user_id)) {
        const { data: byId, error: idErr } = await supabaseAdmin
          .from("ae_users")
          .select("id, credits, pass_unlimited")
          .eq("id", user_id)
          .maybeSingle();
        if (idErr && idErr.code !== "PGRST116") throw idErr;

        if (byId?.id) {
          const mergedCredits =
            credits + Number(byId.credits || 0);
          const mergedPass =
            pass_unlimited || !!byId.pass_unlimited;

          const { error: upCanonicalErr } = await supabaseAdmin
            .from("ae_users")
            .update({
              credits: mergedCredits,
              pass_unlimited: mergedPass,
            })
            .eq("id", canonicalId);
          if (upCanonicalErr) throw upCanonicalErr;

          const { error: delErr } = await supabaseAdmin
            .from("ae_users")
            .delete()
            .eq("id", user_id);
          if (delErr) throw delErr;

          credits = mergedCredits;
          pass_unlimited = mergedPass;
        }
      }
    } else {
      const { data: row, error: upsertErr } = await supabaseAdmin
        .from("ae_users")
        .upsert({ id: user_id, email: emailNorm }, { onConflict: "id" })
        .select("id, credits, pass_unlimited")
        .single();
      if (upsertErr) throw upsertErr;
      canonicalId = String(row.id);
      credits = Number(row.credits || 0);
      pass_unlimited = !!row.pass_unlimited;
    }

    return NextResponse.json({
      ok: true,
      user_id: canonicalId,
      email: emailNorm,
      credits,
      pass_unlimited,
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: String(e?.message || e) },
      { status: 500 }
    );
  }
}
