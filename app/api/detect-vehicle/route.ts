// app/api/detect-vehicle/route.ts
import OpenAI from "openai";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Option = {
  label: string;
  make: string;
  model: string;
  years: string;       // "2019–2021" | "Unknown"
  probability: number; // 0..1
};

function clamp01(n: number) { return Math.max(0, Math.min(1, n)); }
function toLabel(make?: string, model?: string, years?: string) {
  const mm = [make, model].filter(Boolean).join(" ").trim() || "Unknown";
  const yr = years && years !== "Unknown" ? ` — ${years}` : "";
  return (mm + yr).trim();
}
function safeParseJSON(s: string) {
  try { return JSON.parse(s); } catch { return {}; }
}

export async function POST(req: Request) {
  try {
    const { imageBase64, mimeType } = await req.json();
    if (!imageBase64) {
      return Response.json({ ok: false, error: "image manquante" }, { status: 400 });
    }

    const imgUrl = `data:${mimeType || "image/jpeg"};base64,${imageBase64}`;

    // Prompt pour obtenir 3 options max + indicateur de cadrage
    const sys = `Tu es un assistant d'identification de véhicules.
RETOURNE UNIQUEMENT un JSON valide exactement sous la forme :
{
  "bestGuess": { "make": "", "model": "", "yearGuess": "YYYY" },
  "options": [
    { "label": "", "make": "", "model": "", "years": "YYYY–YYYY ou Unknown", "probability": 0.62 },
    { "label": "", "make": "", "model": "", "years": "YYYY–YYYY ou Unknown", "probability": 0.23 },
    { "label": "", "make": "", "model": "", "years": "YYYY–YYYY ou Unknown", "probability": 0.10 }
  ],
  "confidence": 0.62,                     // confiance de la meilleure option
  "needsFullVehicleShot": false,          // true si la photo est trop partielle (vitre, intérieur, bout de carrosserie)
  "feedback": "court conseil si la photo est insuffisante"
}
Règles :
- 3 options max, probabilités qui somment ~1.0.
- Si cadrage trop serré/flou/partiel, baisse "confidence", mets "needsFullVehicleShot": true et donne un feedback utile.
- Si tu es incertain des années, mets "Unknown".
- NE RENVOIE RIEN D'AUTRE QUE CE JSON.`;

    const user = `Identifie la marque/modèle (et fourchette d'années si possible) du véhicule sur cette image.`;

    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_VISION_MODEL || "gpt-4o-mini",
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: sys },
        {
          role: "user",
          content: [
            { type: "text", text: user },
            { type: "image_url", image_url: { url: imgUrl } },
          ],
        },
      ],
    });

    const raw = completion.choices?.[0]?.message?.content ?? "{}";
    const parsed = safeParseJSON(raw);

    // --- Normalisation robuste ---
    const rawOptions: any[] = Array.isArray(parsed?.options) ? parsed.options.slice(0, 3) : [];
    // Si le modèle n'a pas rempli "label", on le construit.
    let options: Option[] = rawOptions.map((o: any) => {
      const make = (o?.make || "").toString().trim() || "Unknown";
      const model = (o?.model || "").toString().trim() || "Unknown";
      const years = (o?.years || "Unknown").toString().trim() || "Unknown";
      const p = Number.isFinite(+o?.probability) ? +o.probability : 0;
      const label = (o?.label || "").toString().trim() || toLabel(make, model, years);
      return { label, make, model, years, probability: clamp01(p) };
    });

    // Si aucune option exploitable, pousse une "Unknown"
    if (!options.length) {
      options = [{ label: "Unknown", make: "Unknown", model: "Unknown", years: "Unknown", probability: 1 }];
    }

    // Recalibrage proba (somme ≈ 1), tri décroissant
    const sum = options.reduce((a, b) => a + b.probability, 0) || 1;
    options = options
      .map(o => ({ ...o, probability: +clamp01(o.probability / sum).toFixed(2) }))
      .sort((a, b) => b.probability - a.probability);

    const top = options[0];
    const confidence = clamp01(Number(parsed?.confidence) || top?.probability || 0);

    // Suggestion : bestGuess si présent, sinon la top option
    const best = parsed?.bestGuess || {};
    const yearFromBest = best?.yearGuess && /^\d{4}$/.test(String(best.yearGuess)) ? Number(best.yearGuess) : undefined;

    const suggestion = {
      make: (best?.make || top?.make || "").trim() || "",
      model: (best?.model || top?.model || "").trim() || "",
      year: yearFromBest,
    };

    // Heuristique "photo insuffisante"
    const needsFullVehicleShot: boolean =
      Boolean(parsed?.needsFullVehicleShot) || confidence < 0.6 ||
      [suggestion.make, suggestion.model].some(v => !v || v.toLowerCase() === "unknown");

    const feedback: string =
      (parsed?.feedback || "").toString().trim() ||
      (needsFullVehicleShot
        ? "Pour une meilleure identification, prends la voiture en entier (angle 3/4 avant, logo/grille/phare visibles)."
        : "Vérifie les options proposées puis valide.");

    return Response.json({
      ok: true,
      suggestion,
      options,
      confidence: +confidence.toFixed(2),
      needsFullVehicleShot,
      feedback,
    });
  } catch (e: any) {
    return Response.json({ ok: false, error: e?.message || "Erreur serveur" }, { status: 500 });
  }
}
