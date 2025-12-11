export const runtime = "nodejs";
export async function GET() {
  const key = process.env.OPENAI_API_KEY?.trim();
  return new Response(JSON.stringify({
    ok: true,
    route: "/api/diag",
    time: new Date().toISOString(),
    env: { OPENAI_API_KEY_present: !!(key && key.length > 10) }
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}