import type { DamageAssessment } from "@/types/domain";
import { estimateFromAssessment } from "./rules";

export function assessAndEstimate(
  assessments: DamageAssessment[] | undefined | null,
  opts: { city?: string; currency?: "USD" | "CAD" | "EUR" }
) {
  const safe: DamageAssessment[] = Array.isArray(assessments) ? assessments : [];
  const estimate = estimateFromAssessment(safe, { currency: opts.currency ?? "USD", city: opts.city });
  return { assessments: safe, estimate };
}
