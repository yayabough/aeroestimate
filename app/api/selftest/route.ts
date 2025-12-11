// app/api/selftest/route.ts
import { NextResponse } from "next/server";

export function GET() {
  const ok = {
    stripePublishable: !!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    stripeSecret: !!process.env.STRIPE_SECRET_KEY,
    supabaseUrl: !!process.env.SUPABASE_URL,
    supabaseServiceRole: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    prices: [
      "PRICE_PHOTO_1","PRICE_PHOTO_3","PRICE_PHOTO_6",
      "PRICE_VIDEO_1","PRICE_VIDEO_3","PRICE_VIDEO_6",
    ].every((k) => !!process.env[k as keyof NodeJS.ProcessEnv]),
  };
  return NextResponse.json(ok);
}
