import type { DetectionResult, DamageAssessment, Panel, FlawKind } from "@/types/domain";
import { detect } from "@/services/detection";
import { analyzeImageWithOpenAI } from "@/services/llm/openai";

/** HF -> fallback to OpenAI Vision. Always returns a safe array. */
export async function analyzePhotoToDamages(
  imgBuf: Buffer,
  base64: string,
  width: number,
  height: number,
  city?: string
): Promise<{ assessments: DamageAssessment[]; det: DetectionResult | null }> {
  try {
    let det: DetectionResult | null = null;
    try { det = await detect(imgBuf, { width, height }); } catch { det = null; }

    let assessments: DamageAssessment[] = [];
    if (det?.detections?.length) {
      assessments = det.detections.map(d => {
        const areaRel = (d.box.w * d.box.h) / (width * height);
        const areaCm2 = Math.max(20, Math.round(areaRel * 12000));
        const severity = areaCm2 > 800 ? "critical" : areaCm2 > 400 ? "severe" : areaCm2 > 150 ? "moderate" : "minor";
        return {
          panel: guessPanel(d.box, width, height),
          kind: mapLabelToKind(d.label),
          severity,
          areaCm2,
          notes: `HF ${(d.box.confidence * 100).toFixed(0)}%`
        };
      });
    }

    if (!assessments.length) {
      const g = await analyzeImageWithOpenAI(base64);
      const raw = Array.isArray(g?.damages) ? g.damages : [];
      assessments = raw.map((d: any) => ({
        panel: normalizePanel(String(d.part || "unknown")),
        kind: normalizeKind(String(d.type || "other")),
        severity: (["minor","moderate","severe","critical"] as const).includes(d.severity) ? d.severity : "moderate",
        areaCm2: typeof d.area_cm2 === "number" ? Math.max(10, Math.round(d.area_cm2)) : 120,
        notes: d.notes ? `AI: ${d.notes}` : "AI vision",
        needsReplacement: !!d.needs_replacement
      }));
    }

    return { assessments: Array.isArray(assessments) ? assessments : [], det: det ?? null };
  } catch {
    return { assessments: [], det: null };
  }
}

/* --- helpers --- */

function mapLabelToKind(lbl: string): FlawKind {
  const l = lbl.toLowerCase();
  if (l.includes("dent")) return "dent";
  if (l.includes("rust")) return "rust";
  if (l.includes("crack")) return "crack";
  if (l.includes("peel") || l.includes("paint")) return "paint_peel";
  if (l.includes("light")) return "light_failure";
  if (l.includes("wheel")) return "wheel_damage";
  if (l.includes("tire")) return "tire_wear";
  return "scratch";
}

function normalizeKind(t: string): FlawKind {
  const l = t.toLowerCase();
  if (l.includes("broken") && l.includes("glass")) return "broken_glass";
  if (l.includes("glass")) return "broken_glass";
  if (l.includes("headlight") || l.includes("taillight") || l.includes("light")) return "light_failure";
  if (l.includes("mirror")) return "mirror_damage";
  if (l.includes("tire")) return "tire_wear";
  if (l.includes("wheel")) return "wheel_damage";
  if (l.includes("alignment")) return "alignment_issue";
  if (l.includes("suspension")) return "suspension_noise";
  if (l.includes("brake")) return "brake_issue";
  if (l.includes("engine")) return "engine_issue";
  if (l.includes("electrical")) return "electrical_issue";
  if (l.includes("hvac") || l.includes("ac") || l.includes("a/c")) return "hvac_issue";
  if (l.includes("exhaust")) return "exhaust_issue";
  if (l.includes("leak")) return "fluid_leak";
  if (l.includes("rust")) return "rust";
  if (l.includes("paint")) return "paint_peel";
  if (l.includes("crack")) return "crack";
  if (l.includes("dent")) return "dent";
  if (l.includes("scratch")) return "scratch";
  return "other";
}

function guessPanel(box: { x:number; y:number; w:number; h:number }, W:number, H:number): Panel {
  const cx = box.x + box.w/2, cy = box.y + box.h/2;
  if (cy < H * 0.18) return "hood";
  if (cy > H * 0.82) return "front_bumper";
  return cx < W/2 ? "front_left_door" : "front_right_door";
}

function normalizePanel(p: string): Panel {
  const s = p.toLowerCase();
  const map: Record<string, Panel> = {
    "front_bumper":"front_bumper","rear_bumper":"rear_bumper",
    "hood":"hood","trunk":"trunk","roof":"roof",
    "front_left_door":"front_left_door","front_right_door":"front_right_door",
    "rear_left_door":"rear_left_door","rear_right_door":"rear_right_door",
    "left_fender":"left_fender","right_fender":"right_fender",
    "left_quarter":"left_quarter","right_quarter":"right_quarter",
    "windshield":"windshield","side_window_left":"side_window_left","side_window_right":"side_window_right",
    "headlight_left":"headlight_left","headlight_right":"headlight_right",
    "taillight_left":"taillight_left","taillight_right":"taillight_right",
    "mirror_left":"mirror_left","mirror_right":"mirror_right",
    "tire_front_left":"tire_front_left","tire_front_right":"tire_front_right",
    "tire_rear_left":"tire_rear_left","tire_rear_right":"tire_rear_right",
    "wheel_front_left":"wheel_front_left","wheel_front_right":"wheel_front_right",
    "wheel_rear_left":"wheel_rear_left","wheel_rear_right":"wheel_rear_right",
    "engine_bay":"engine_bay","undercarriage":"undercarriage","exhaust":"exhaust",
    "unknown":"unknown"
  };
  return map[s] ?? "unknown";
}
