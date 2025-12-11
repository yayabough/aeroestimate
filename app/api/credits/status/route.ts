// app/api/credits/status/route.ts
import { NextResponse } from "next/server";
import { supabaseAdmin } from "lib/supabaseAdmin";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const user_id = searchParams.get("user_id");
    if (!user_id) return NextResponse.json({ ok:false, error:"missing user_id" }, { status: 400 });

    const { data, error } = await supabaseAdmin
      .from("ae_users")
      .select("id, credits, pass_unlimited")
      .eq("id", user_id)
      .single();

    if (error && error.code !== "PGRST116") throw error; // pas trouvé -> null

    return NextResponse.json({
      ok: true,
      credits: data?.credits ?? 0,
      pass_unlimited: data?.pass_unlimited ?? false,
    });
  } catch (e:any) {
    return NextResponse.json({ ok:false, error:String(e?.message||e) }, { status: 500 });
  }
}
