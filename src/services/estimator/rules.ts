import { DamageAssessment, Estimate, EstimateLine, Panel, FlawKind } from "@/types/domain";

/* ---------- regional labor ---------- */
export function regionalLaborRate(city?: string): number {
  if (!city) return 95;
  const c = city.toLowerCase();
  if (/(new york|san francisco|bay|los angeles|toronto|london|paris|zurich)/.test(c)) return 135;
  if (/(vancouver|seattle|boston|chicago|montreal|berlin)/.test(c)) return 115;
  return 95;
}

const TAX_RATE = 0.0;

/* ---------- helpers by category ---------- */
const isGlass   = (p: Panel) => ["windshield","side_window_left","side_window_right"].includes(p);
const isLight   = (p: Panel) => ["headlight_left","headlight_right","taillight_left","taillight_right"].includes(p);
const isMirror  = (p: Panel) => ["mirror_left","mirror_right"].includes(p);
const isDoor    = (p: Panel) => /door/.test(p);
const isPanel   = (p: Panel) => ["hood","trunk","roof","left_fender","right_fender","left_quarter","right_quarter"].includes(p) || isDoor(p) || /bumper/.test(p);
const isTire    = (p: Panel) => p.startsWith("tire_");
const isWheel   = (p: Panel) => p.startsWith("wheel_");
const isPowertrain = (p: Panel) => p === "engine_bay" || p === "exhaust" || p === "undercarriage";

/* ---------- parts cost medians (very rough) ---------- */
function partsCost(part: Panel, kind: FlawKind, severity: DamageAssessment["severity"]): number {
  if (isGlass(part)) return 350;                         // windshield/window
  if (isLight(part)) return severity === "severe" ? 450 : 250;
  if (isMirror(part)) return severity === "severe" ? 280 : 160;
  if (isTire(part)) return 140;                          // single tire (mid budget)
  if (isWheel(part)) return severity === "severe" ? 420 : 280;

  if (part.includes("bumper")) return severity === "severe" ? 900 : 550;
  if (isDoor(part) || /fender|quarter|hood|trunk/.test(part)) return severity === "severe" ? 750 : 380;

  if (kind === "engine_issue")      return severity === "critical" ? 1200 : severity === "severe" ? 800 : 300;
  if (kind === "electrical_issue")  return severity === "severe" ? 450 : 220;
  if (kind === "hvac_issue")        return 350;
  if (kind === "exhaust_issue")     return severity === "severe" ? 500 : 250;
  if (kind === "brake_issue")       return 220;          // pads/rotor average one axle
  if (kind === "suspension_noise")  return severity === "severe" ? 700 : 300;
  if (kind === "fluid_leak")        return 80;           // hoses/seals average
  if (kind === "alignment_issue")   return 0;            // service, not parts usually
  return 150;
}

/* ---------- materials (paint etc.) ---------- */
function materialsCost(part: Panel, kind: FlawKind, severity: DamageAssessment["severity"]): number {
  if (isGlass(part) || isLight(part) || isMirror(part) || isTire(part) || isWheel(part)) return 0;
  if (kind === "scratch" || kind === "paint_peel" || kind === "crack" || (isPanel(part) && kind === "dent")) {
    if (severity === "minor") return 90;
    if (severity === "moderate") return 140;
    if (severity === "severe") return 220;
    return 260;
  }
  if (kind === "rust") return severity === "minor" ? 80 : severity === "moderate" ? 140 : 220;
  return 0;
}

/* ---------- labor hours ---------- */
function laborHours(part: Panel, kind: FlawKind, severity: DamageAssessment["severity"], needsReplacement: boolean): number {
  if (isGlass(part)) return needsReplacement ? 1.8 : 0.8;
  if (isLight(part)) return needsReplacement ? 1.0 : 0.5;
  if (isMirror(part)) return needsReplacement ? 0.8 : 0.5;
  if (isTire(part)) return 0.5;                          // mount/balance single
  if (isWheel(part)) return 0.6;

  if (kind === "alignment_issue") return 1.0;
  if (kind === "brake_issue") return severity === "severe" ? 2.0 : 1.2;
  if (kind === "suspension_noise") return severity === "severe" ? 3.5 : 2.0;
  if (kind === "exhaust_issue") return severity === "severe" ? 2.5 : 1.5;
  if (kind === "hvac_issue") return 2.0;
  if (kind === "electrical_issue") return severity === "severe" ? 2.5 : 1.5;
  if (kind === "engine_issue") return severity === "critical" ? 6.0 : severity === "severe" ? 4.0 : 2.0;
  if (kind === "fluid_leak") return severity === "severe" ? 2.5 : 1.0;

  // body/paint
  const replaceBonus = needsReplacement ? 1.5 : 0;
  if (kind === "dent") {
    if (severity === "minor") return 2 + replaceBonus;
    if (severity === "moderate") return 4 + replaceBonus;
    if (severity === "severe") return 8 + replaceBonus;
    return 10 + replaceBonus;
  }
  if (kind === "scratch" || kind === "paint_peel" || kind === "crack") {
    if (severity === "minor") return 1 + replaceBonus;
    if (severity === "moderate") return 2 + replaceBonus;
    if (severity === "severe") return 4 + replaceBonus;
    return 5 + replaceBonus;
  }
  if (kind === "rust") {
    if (severity === "minor") return 2 + replaceBonus;
    if (severity === "moderate") return 3 + replaceBonus;
    if (severity === "severe") return 5 + replaceBonus;
    return 6 + replaceBonus;
  }
  return 1.5 + replaceBonus;
}

/* ---------- main estimator ---------- */
export function estimateFromAssessment(
  assessments: DamageAssessment[],
  opts: { currency: Estimate["currency"]; city?: string }
): Estimate {
  const lr = regionalLaborRate(opts.city);
  const lines: EstimateLine[] = [];

  for (const a of assessments) {
    const needsPart =
      a.needsReplacement ||
      isGlass(a.panel) || isLight(a.panel) || isMirror(a.panel) ||
      (a.kind !== "scratch" && a.kind !== "paint_peel" && a.severity !== "minor") ||
      (a.kind === "wheel_damage") || (a.kind === "brake_issue") || (a.kind === "engine_issue");

    const lh = laborHours(a.panel, a.kind, a.severity, needsPart);
    const laborCost = Math.round(lh * lr);
    const mats = materialsCost(a.panel, a.kind, a.severity);
    const part = needsPart ? partsCost(a.panel, a.kind, a.severity) : 0;

    const niceKind = labelKind(a.kind, a.panel);
    lines.push({ item: `Labor (${niceKind}, ${a.severity})`, qty: lh, unit: "labor_hour", price: lr, subtotal: Math.round(lh * lr) });
    if (mats) lines.push({ item: "Paint & materials", qty: 1, unit: "material", price: mats, subtotal: mats });
    if (part) lines.push({ item: `Replacement part (${partLabel(a.panel)})`, qty: 1, unit: "material", price: part, subtotal: part });
  }

  const subtotal = lines.reduce((s, x) => s + x.subtotal, 0);
  const tax = Math.round(subtotal * TAX_RATE);
  const total = subtotal + tax;
  const confidence = assessments.length >= 2 ? 0.78 : assessments.length === 1 ? 0.68 : 0.45;

  return { currency: opts.currency, city: opts.city, lines, total, confidence };
}

/* ---------- labels ---------- */
function partLabel(p: Panel) {
  return p.replaceAll("_"," ");
}
function labelKind(k: FlawKind, p: Panel) {
  if (isGlass(p)) return "glass service";
  if (isLight(p)) return "lamp service";
  if (isMirror(p)) return "mirror service";
  if (isTire(p)) return "tire service";
  if (isWheel(p)) return "wheel service";
  switch (k) {
    case "alignment_issue": return "alignment";
    case "engine_issue": return "engine diagnostic/repair";
    case "electrical_issue": return "electrical diagnostic/repair";
    case "brake_issue": return "brake service";
    case "suspension_noise": return "suspension service";
    case "fluid_leak": return "leak diagnosis/repair";
    case "exhaust_issue": return "exhaust service";
    case "hvac_issue": return "HVAC service";
    default: return k.replaceAll("_"," ");
  }
}
