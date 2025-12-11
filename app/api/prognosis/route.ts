// app/api/prognosis/route.ts
import { computePrognosisFromModel } from "./compute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

function noStoreJson(obj: any, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      "Pragma": "no-cache",
      "Expires": "0",
    },
  });
}

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch {}
  const { analysis, imageDataUrl } = body || {};

  if (!analysis) return noStoreJson({ ok: false, error: "analysis required" }, 400);

  const model = process.env.OPENAI_VISION_MODEL || "gpt-4o-mini";
  const hasKey = !!process.env.OPENAI_API_KEY;
  const hasImage = !!imageDataUrl;

  try {
    const prognosis = await computePrognosisFromModel(analysis, { model, imageDataUrl });
    // Helpful meta for you to verify in Network → Response
    return noStoreJson({ ok: true, prognosis, meta: { source: hasKey ? "openai" : "fallback", model, vision: hasImage, ts: Date.now() } });
  } catch (e: any) {
    console.error("[/api/prognosis] error:", e?.message || e);
    return noStoreJson({ ok: true, prognosis: null, meta: { source: "fallback", error: String(e?.message || e) } });
  }
}
