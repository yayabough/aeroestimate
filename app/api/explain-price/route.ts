// app/api/explain-price/route.ts
import OpenAI from "openai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export async function POST(req: Request) {
  try {
    const { analysis, comps, locale = "fr-CA" } = await req.json();

    if (!analysis?.lineItems?.length) {
      return Response.json({ ok:false, error:"analysis.lineItems required" }, { status:400 });
    }

    const li = analysis.lineItems.map((x:any, i:number) => ({
      idx: i,
      part: x.part, action: x.action, severity: x.severity || null,
      laborHours: +x.laborHours || 0,
      laborRate: +analysis.laborRate || 0,
      partsCost: +x.partsCost || 0,
      paintUSD: +x.paintUSD || 0,
      lineTotal: typeof x.lineTotal === "number"
        ? +x.lineTotal
        : +(((+analysis.laborRate||0)*(+x.laborHours||0)) + (+x.partsCost||0) + (+x.paintUSD||0)).toFixed(2),
      why: x.why || null
    }));

    const payload = {
      id: analysis.id,
      vehicle: (analysis as any).vehicle || null,
      city: analysis.city || null,
      totals: analysis.totals,
      lineItems: li,
      comps: Array.isArray(comps) ? comps : [],
    };

    const prompt = `
Tu es un expert carrosserie. Explique le prix d'un devis à partir:
- des postes (heures × taux, pièces/matériaux, total de ligne),
- des “comps” (medians p50 + p10/p90 + n),
- de la sévérité et des indices visuels si fournis dans "why".

Rends STRICTEMENT un JSON:
{
  "summary": "2 à 3 phrases",
  "bullets": ["• ...", "• ..."],
  "math": {
    "items": [
      { "part":"", "action":"", "laborHours":0, "laborRate":0, "laborTotal":0, "parts":0, "paint":0, "lineTotal":0 }
    ],
    "subtotal": 0, "contingency": 0, "estimatedTotal": 0
  },
  "crossCheck": [
    { "label":"", "median":0, "p10":0, "p90":0, "n":0, "comment":"" }
  ],
  "confidence":"low|med|high",
  "caveats":[ "..." ]
}

Règles:
- Utilise UNIQUEMENT les chiffres fournis; ne crée pas de nouveaux prix.
- Associe "Sand and repaint" ↔ cluster "Materials"; "replace" ↔ "OE/Aftermarket".
- Si n<3 ou (p90-p10)/p50>0.8 → prudence.
- Si le total est inférieur à la médiane pertinente, explique (retouche locale vs kit complet, etc.).
- Style concis, concret.
`;

    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_VISION_MODEL || "gpt-4o-mini",
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `Réponds en JSON (${locale}) et ne fournis que le JSON.` },
        { role: "user", content: JSON.stringify(payload) },
        { role: "user", content: prompt }
      ],
    });

    const raw = completion.choices?.[0]?.message?.content || "{}";
    let out: any;
    try { out = JSON.parse(raw); } catch { out = { summary:"", bullets:[], math:{}, crossCheck:[], confidence:"low", caveats:[] }; }

    return Response.json({ ok:true, explanation: out });
  } catch (e:any) {
    return Response.json({ ok:false, error: e?.message || "explain_failed" }, { status:500 });
  }
}
