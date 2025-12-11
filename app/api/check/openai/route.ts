// app/api/check/openai/route.ts
import OpenAI from "openai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const key = process.env.OPENAI_API_KEY;
    if (!key) {
      return Response.json({ ok: false, usedOpenAI: false, error: "OPENAI_API_KEY missing" });
    }
    const client = new OpenAI({ apiKey: key });
    // very light call; no tokens billed
    const models = await client.models.list();
    return Response.json({
      ok: true,
      usedOpenAI: true,
      sampleModels: models.data.slice(0, 3).map((m) => m.id),
    });
  } catch (e: any) {
    return Response.json({ ok: false, usedOpenAI: false, error: String(e?.message || e) });
  }
}
