import { NextRequest } from "next/server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function decodeB64(dataUrlOrB64:string) {
  const b64 = dataUrlOrB64.includes("base64,")
    ? dataUrlOrB64.split("base64,").pop()!
    : dataUrlOrB64;
  return Buffer.from(b64, "base64");
}

export async function POST(req: NextRequest) {
  try {
    const { to, subject, text, html, attachments, replyTo } = await req.json();
    if (!Array.isArray(to) || !to.length) return Response.json({ ok:false, error:"missing_recipients" }, { status:400 });

    const key = process.env.RESEND_API_KEY, from = process.env.APP_FROM_EMAIL;
    if (!key || !from) return Response.json({ ok:false, error:"email_not_configured" }, { status:500 });

    const payload:any = {
      from, to, subject: subject || "Estimate review request",
      text: text || "", html: html || `<pre>${(text||"").replace(/</g,"&lt;")}</pre>`,
      reply_to: replyTo || undefined,
      attachments: (attachments||[]).map((a:any)=>({
        filename: a.filename,
        content: decodeB64(a.content),
        contentType: a.contentType || "application/octet-stream"
      }))
    };

    const r = await fetch("https://api.resend.com/emails", {
      method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${key}` },
      body: JSON.stringify(payload)
    }).then(r=>r.json());

    if (r?.error) return Response.json({ ok:false, error:r.error?.message || "send_failed" }, { status:500 });
    return Response.json({ ok:true, id:r.id });
  } catch (e:any) {
    return Response.json({ ok:false, error:e?.message || "send_failed" }, { status:500 });
  }
}
