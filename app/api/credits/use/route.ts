// app/api/credits/use/route.ts
import { NextResponse } from "next/server";
import { supabaseAdmin } from "lib/supabaseAdmin";

export async function POST(request: Request) {
  try {
    const { user_id } = await request.json();
    if (!user_id) return NextResponse.json({ ok:false, error:"missing user_id" }, { status: 400 });

    // appelle la RPC use_credit(uuid) que tu as créée
    const { data, error } = await supabaseAdmin.rpc("use_credit", { p_user_id: user_id });
    if (error) throw error;

    return NextResponse.json({ ok: !!data, used: !!data });
  } catch (e:any) {
    return NextResponse.json({ ok:false, error:String(e?.message||e) }, { status: 500 });
  }
}
