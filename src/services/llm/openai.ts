import OpenAI from "openai";
import type { DamageSeverity, FlawKind, Panel } from "@/types/domain";

const model = process.env.OPENAI_VISION_MODEL || "gpt-4o-mini";

export async function analyzeImageWithOpenAI(base64: string): Promise<{
  damages: Array<{
    part: Panel | string;
    type: FlawKind | string;
    severity: DamageSeverity;
    needs_replacement: boolean;
    area_cm2?: number;
    notes?: string;
    confidence?: number;
  }>;
  confidence_overall?: number;
  reasoning?: string;
}> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY missing");

  const client = new OpenAI({ apiKey });

  const sys = `
You are an auto repair expert. Output ONLY JSON (no prose).
Detect visible issues in a car photo.

Allowed "part" values:
front_bumper,rear_bumper,hood,trunk,roof,
front_left_door,front_right_door,rear_left_door,rear_right_door,
left_fender,right_fender,left_quarter,right_quarter,
windshield,side_window_left,side_window_right,
headlight_left,headlight_right,taillight_left,taillight_right,
mirror_left,mirror_right,
tire_front_left,tire_front_right,tire_rear_left,tire_rear_right,
wheel_front_left,wheel_front_right,wheel_rear_left,wheel_rear_right,
engine_bay,undercarriage,exhaust,unknown

Allowed "type" values (flaw kind):
scratch,dent,rust,paint_peel,crack,broken_glass,light_failure,mirror_damage,
tire_wear,wheel_damage,fluid_leak,alignment_issue,suspension_noise,brake_issue,
engine_issue,electrical_issue,hvac_issue,exhaust_issue,other

Severity: minor | moderate | severe | critical

Return exactly:
{"damages":[
  {"part":"...", "type":"...", "severity":"...", "needs_replacement":false, "area_cm2":120, "notes":"...", "confidence":0.8}
], "confidence_overall":0.7, "reasoning":"short"}
`.trim();

  const userContent: any[] = [
    { type: "text", text: "Analyze this car photo and return ONLY the JSON described by the system prompt." },
    { type: "image_url", image_url: { url: `data:image/jpeg;base64,${base64}` } }
  ];

  const res = await client.chat.completions.create({
    model,
    messages: [
      { role: "system", content: sys },
      { role: "user", content: userContent }
    ],
    response_format: { type: "json_object" },
    temperature: 0.2
  });

  const content = res.choices?.[0]?.message?.content ?? "{}";
  try {
    const parsed = JSON.parse(content);
    if (!Array.isArray(parsed?.damages)) return { damages: [], confidence_overall: 0.4, reasoning: "unparsable" };
    parsed.damages = parsed.damages.map((d: any) => ({
      part: String(d.part || "unknown"),
      type: String(d.type || "other"),
      severity: (["minor","moderate","severe","critical"] as const).includes(d.severity) ? d.severity : "moderate",
      needs_replacement: !!d.needs_replacement,
      area_cm2: typeof d.area_cm2 === "number" ? Math.max(5, Math.round(d.area_cm2)) : 120,
      notes: d.notes ? String(d.notes) : undefined,
      confidence: typeof d.confidence === "number" ? Math.min(1, Math.max(0, d.confidence)) : 0.6
    }));
    parsed.confidence_overall = typeof parsed.confidence_overall === "number" ? parsed.confidence_overall : 0.6;
    return parsed;
  } catch {
    return { damages: [], confidence_overall: 0.4, reasoning: "json_error" };
  }
}
