// app/types/video-context.ts

export type SystemKind =
  | "engine"
  | "transmission"
  | "front_wheel"
  | "rear_wheel"
  | "brakes"
  | "suspension"
  | "body"
  | "exhaust"
  | "cooling"
  | "electrical"
  | "unknown"
  | string;

export type IssueKind =
  | "smoke"
  | "fluid_leak"
  | "wobble_or_vibration"
  | "noise"
  | "warning_light"
  | "paint_or_body"
  | "impact"
  | "other"
  | string;

export type VideoIssue = {
  id: string;
  system: SystemKind;
  kind: IssueKind;
  severity: "low" | "moderate" | "high";
  /** Impact sur la conduite globale du véhicule */
  drivableImpact: "none" | "caution" | "no_drive";
  confidence: number; // 0..1
  notes?: string;
};

export type VideoContext = {
  source: "video";
  issues: VideoIssue[];
  primaryScenario?: {
    system: SystemKind;
    label: string;
    worstCaseUSDLow?: number;
    worstCaseUSDHigh?: number;
  };
  dashboardWarnings?: { label: string; code?: string }[];
  notes?: string;
  /** Dump brut du modèle pour debug */
  raw?: any;
};
