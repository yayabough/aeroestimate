// lib/email.ts
import { Resend } from "resend";

const resendKey = process.env.RESEND_API_KEY || "";
const fromEmail =
  process.env.AE_EMAIL_FROM || "AeroEstimate <onboarding@resend.dev>";

let resend: Resend | null = null;

if (!resendKey) {
  console.warn("⚠️ RESEND_API_KEY is not set – email sending disabled.");
} else {
  resend = new Resend(resendKey);
}

/**
 * Envoie l’email avec le code. Retourne true si Resend a été appelé sans erreur,
 * false sinon (clé manquante ou erreur API).
 */
export async function sendLoginCodeEmail(
  to: string,
  code: string
): Promise<boolean> {
  if (!resend) {
    console.warn(
      "sendLoginCodeEmail called without Resend configured (no RESEND_API_KEY)."
    );
    return false;
  }

  try {
    const result = await resend.emails.send({
      from: fromEmail,
      to,
      subject: "Your AeroEstimate sign-in code",
      text: `Your AeroEstimate code is: ${code}\n\nEnter this code to attach your credits across devices.`,
    });

    console.log("✅ Resend email send result:", result);
    return true;
  } catch (err) {
    console.error("❌ Resend email error:", err);
    return false;
  }
}
