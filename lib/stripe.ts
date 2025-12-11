// lib/stripe.ts
import Stripe from "stripe";

const stripeKey = process.env.STRIPE_SECRET_KEY;

if (!stripeKey) {
  console.warn("⚠️ STRIPE_SECRET_KEY is not set – Stripe client is disabled at build time.");
}

// On exporte soit une instance Stripe, soit null (à tester dans les routes)
export const stripe = stripeKey ? new Stripe(stripeKey) : null;
