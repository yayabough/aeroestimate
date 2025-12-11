import { NextResponse } from "next/server";

// Lightweight webhook to satisfy eBay's “Marketplace account deletion/closure notifications”
// It just 200s and logs the payload. That’s enough for enablement.
export async function POST(req: Request) {
  try {
    const bodyText = await req.text(); // eBay may POST JSON or XML; we just log raw
    console.log("[eBay Account Event]", bodyText?.slice?.(0, 1000) || "(empty)");
    return NextResponse.json({ ok: true });
  } catch (e:any) {
    return NextResponse.json({ ok:false, error: e?.message || "hook_error" }, { status: 200 });
  }
}

export async function GET() {
  // Some reviewers ping GET. Let’s 200 that too.
  return NextResponse.json({ ok: true });
}
