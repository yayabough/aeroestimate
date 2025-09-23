import OpenAI from "openai";

export const runtime = "nodejs";

type Body = { imageBase64?: string; mimeType?: string | null; city?: string | null };

type LineItem = {
  part: string;
  severity: "minor" | "moderate" | "severe";
  laborHours: number;
  partsCost: number;
  paint?: boolean;
  notes?: string;
};

type AnalysisOut = {
  summary: string;
  model: string;
  laborRate: number;
  lineItems: Array<
    LineItem & {
      laborCost: number;
      paintCost: number;
      lineTotal: number;
    }
  >;
  totals: { subtotal: number; contingency: number; estimatedTotal: number };
};

function json(status: number, data: unknown) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Body;
    const { imageBase64, mimeType = "image/jpeg" } = body ?? {};
    if (!imageBase64 || imageBase64.length < 30) {
      return json(400, { ok: false, analysisError: "imageBase64 is required" });
    }

    const key = process.env.OPENAI_API_KEY?.trim();
    const hasKey = !!key && key.length > 10;

    // Defaults if model fails or no key
    const defaultLabor = 95;

    async function withModel(): Promise<AnalysisOut> {
      if (!hasKey) throw new Error("Missing OPENAI_API_KEY");

      const client = new OpenAI({
        apiKey: key!,
        // needed if you're using Project API keys
        defaultHeaders: { "OpenAI-Beta": "keys=v1" },
      });

      const dataUrl = `data:${mimeType};base64,${imageBase64}`;

      const sys =
        "You are an auto body estimator. Return ONLY strict JSON, no prose. " +
        "Fields: { summary: string, items: [{ part: string, severity: 'minor'|'moderate'|'severe', laborHours: number, partsCost: number, paint?: boolean, notes?: string }] }. " +
        "Be concise but realistic. If unclear, still propose a reasonable estimate.";

      const userContent = [
        { type: "text", text: "Analyze the visible damage and propose repair items with costs." },
        { type: "image_url", image_url: { url: dataUrl } } as any,
      ];

      const chat = await client.chat.completions.create({
        model: "gpt-4o-mini",
        temperature: 0.2,
        messages: [
          { role: "system", content: sys },
          { role: "user", content: userContent as any },
        ],
      });

      let raw = chat.choices?.[0]?.message?.content?.trim() ?? "{}";
      raw = raw.replace(/```json|```/g, "");
      let parsed: any;
      try {
        parsed = JSON.parse(raw);
      } catch {
        // fallback: ask again for JSON
        const second = await client.chat.completions.create({
          model: "gpt-4o-mini",
          temperature: 0,
          messages: [
            { role: "system", content: sys },
            { role: "user", content: "Return the JSON now with fields {summary, items:[...]}. No markdown." },
          ],
        });
        let raw2 = second.choices?.[0]?.message?.content?.trim() ?? "{}";
        raw2 = raw2.replace(/```json|```/g, "");
        parsed = JSON.parse(raw2);
      }

      const items: LineItem[] = Array.isArray(parsed?.items) ? parsed.items : [];
      const summary: string = String(parsed?.summary || "Detected body damage.");

      // Price math
      const laborRate = defaultLabor;
      const enriched = items.map((it: LineItem) => {
        const hours = Math.max(0, Number(it.laborHours) || 0);
        const parts = Math.max(0, Number(it.partsCost) || 0);
        const paintCost = it.paint ? 180 : 0; // flat paint blend allowance
        const laborCost = Math.round(hours * laborRate);
        const lineTotal = laborCost + parts + paintCost;
        return { ...it, laborCost, paintCost, lineTotal };
      });

      const subtotal = enriched.reduce((s, li) => s + li.lineTotal, 0);
      const contingency = Math.round(subtotal * 0.1);
      const estimatedTotal = subtotal + contingency;

      return {
        summary,
        model: chat.model ?? "gpt-4o-mini",
        laborRate,
        lineItems: enriched,
        totals: { subtotal, contingency, estimatedTotal },
      };
    }

    let analysis: AnalysisOut;
    try {
      analysis = await withModel();
    } catch (err: any) {
      // Fallback when no key or API fails: a simple generic estimate
      const summary = "Visible cosmetic/body damage detected. This is a rough, offline estimate.";
      const guess: LineItem[] = [
        { part: "Bodywork & prep", severity: "moderate", laborHours: 3, partsCost: 80, paint: true },
      ];
      const laborRate = defaultLabor;
      const enriched = guess.map((it) => {
        const paintCost = it.paint ? 180 : 0;
        const laborCost = Math.round(it.laborHours * laborRate);
        const lineTotal = laborCost + it.partsCost + paintCost;
        return { ...it, laborCost, paintCost, lineTotal };
      });
      const subtotal = enriched.reduce((s, li) => s + li.lineTotal, 0);
      const contingency = Math.round(subtotal * 0.1);
      const estimatedTotal = subtotal + contingency;

      return json(200, {
        ok: true,
        analysis: {
          summary,
          model: "offline-fallback",
          laborRate,
          lineItems: enriched,
          totals: { subtotal, contingency, estimatedTotal },
        },
        env: { OPENAI_API_KEY_present: hasKey },
      });
    }

    return json(200, {
      ok: true,
      analysis,
      env: { OPENAI_API_KEY_present: hasKey },
    });
  } catch (e: any) {
    return json(500, { ok: false, analysisError: String(e?.message ?? e) });
  }
}

export async function GET() {
  return json(405, { ok: false, error: "Method Not Allowed" });
}
