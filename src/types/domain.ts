export type BBox = { x: number; y: number; w: number; h: number; confidence: number };

export type Detection = { label: string; box: BBox };
export type DetectionResult = { detections: Detection[]; width: number; height: number };

/** Supported vehicle panels/components */
export type Panel =
  | "front_bumper" | "rear_bumper"
  | "hood" | "trunk" | "roof"
  | "front_left_door" | "front_right_door"
  | "rear_left_door" | "rear_right_door"
  | "left_fender" | "right_fender"
  | "left_quarter" | "right_quarter"
  | "windshield" | "side_window_left" | "side_window_right"
  | "headlight_left" | "headlight_right"
  | "taillight_left" | "taillight_right"
  | "mirror_left" | "mirror_right"
  | "tire_front_left" | "tire_front_right" | "tire_rear_left" | "tire_rear_right"
  | "wheel_front_left" | "wheel_front_right" | "wheel_rear_left" | "wheel_rear_right"
  | "engine_bay" | "undercarriage" | "exhaust"
  | "unknown";

/** All flaw categories this app recognizes */
export type FlawKind =
  | "scratch" | "dent" | "rust" | "paint_peel" | "crack"
  | "broken_glass" | "light_failure" | "mirror_damage"
  | "tire_wear" | "wheel_damage"
  | "fluid_leak" | "alignment_issue" | "suspension_noise" | "brake_issue"
  | "engine_issue" | "electrical_issue" | "hvac_issue" | "exhaust_issue"
  | "other";

/** Severity scale */
export type DamageSeverity = "minor" | "moderate" | "severe" | "critical";

/** One detected/assessed issue */
export type DamageAssessment = {
  panel: Panel;
  kind: FlawKind;
  severity: DamageSeverity;
  areaCm2: number;           // for non-area faults just keep a small default
  notes?: string;
  needsReplacement?: boolean;
};

/** Estimate line items */
export type EstimateLine = {
  item: string;
  qty: number;
  unit: "labor_hour" | "material" | "flat";
  price: number;
  subtotal: number;
};

/** Full estimate */
export type Estimate = {
  currency: "USD" | "CAD" | "EUR";
  city?: string;
  lines: EstimateLine[];
  total: number;
  confidence: number;
};
