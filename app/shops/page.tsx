"use client";
import { useMemo, useState } from "react";
import Link from "next/link";

function getParam(name: string) {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(location.search).get(name) || "";
}

const TEMPLATES = {
  short: (city:string, total:string, cur:string) =>
`Hello,

Could you please provide a repair quote for my vehicle? I have a line-item estimate attached.

• City: ${city || "—"}
• Estimate total: ${total ? `${cur} ${total}` : "—"}

Thank you!`,
  detailed: (city:string, total:string, cur:string) =>
`Hello,

I'd like a repair quote based on the attached estimate (photo + line items). Basic info:
• City: ${city || "—"}
• Total (parts + labor): ${total ? `${cur} ${total}` : "—"}

Please reply with:
1) Rough price range,
2) Soonest appointment date,
3) Whether you handle insurance.

Thanks!`
};

function buildLinks(provider: string, to: string[], subject: string, body: string) {
  const toStr = encodeURIComponent(to.join(","));
  const su = encodeURIComponent(subject);
  const bo = encodeURIComponent(body);
  switch (provider) {
    case "gmail":
      return `https://mail.google.com/mail/?view=cm&to=${toStr}&su=${su}&body=${bo}`;
    case "outlook":
      return `https://outlook.live.com/mail/deeplink/compose?to=${toStr}&subject=${su}&body=${bo}`;
    default: // mailto / Apple Mail / default client
      return `mailto:${to.join(",")}?subject=${su}&body=${bo}`;
  }
}

export default function ShopsPage() {
  const city = useMemo(()=>getParam("city"),[]);
  const total = useMemo(()=>getParam("total"),[]);
  const cur = useMemo(()=>getParam("cur") || "USD",[]);
  const analysisId = useMemo(()=>getParam("analysisId"),[]);

  const [provider, setProvider] = useState<"gmail"|"outlook"|"mailto">("gmail");
  const [emails, setEmails] = useState<string>("");
  const [tpl, setTpl] = useState<"short"|"detailed">("short");

  const list = emails.split(/[,\s;]+/).filter(Boolean);
  const subject = `Repair quote request — ${city || "your city"}`;
  const body = TEMPLATES[tpl](city, total, cur) + (analysisId ? `\n\nEstimate ID: ${analysisId}` : "");

  const composeHref = buildLinks(provider, list, subject, body);
  const mapsHref = `https://www.google.com/maps/search/auto+body+shop+${encodeURIComponent(city || "")}`;

  return (
    <main className="container pb-safe">
      <section className="card cardGlow">
        <h3 className="cardTitle">Share to shops</h3>
        <p className="muted">Send your estimate to local shops to get quotes. We do <b>not</b> share anything automatically.</p>

        <div className="whyBox">
          <div className="whyItem">
            <div>
              <div className="whyTitle">Open Google Maps</div>
              <div className="whyMeta">Search body shops near {city || "you"}.</div>
            </div>
            <a className="btn small" href={mapsHref} target="_blank" rel="noreferrer">Open</a>
          </div>

          <div className="whyItem">
            <div style={{display:"grid", gap:8}}>
              <div className="whyTitle">Email your estimate</div>
              <div className="whyMeta">Choose provider, paste shop emails, and pick a template.</div>

              <div className="grid" style={{gridTemplateColumns:"1fr 1fr 1fr"}}>
                <button className={`btn small ${provider==="gmail"?"":"ghost"}`} onClick={()=>setProvider("gmail")}>Gmail</button>
                <button className={`btn small ${provider==="outlook"?"":"ghost"}`} onClick={()=>setProvider("outlook")}>Outlook</button>
                <button className={`btn small ${provider==="mailto"?"":"ghost"}`} onClick={()=>setProvider("mailto")}>Apple Mail</button>
              </div>

              <label>Shop emails (comma or space separated)</label>
              <input className="input" placeholder="shop1@email.com, shop2@mail.com" value={emails} onChange={e=>setEmails(e.target.value)} />

              <label>Template</label>
              <div className="grid" style={{gridTemplateColumns:"1fr 1fr"}}>
                <button className={`btn small ${tpl==="short"?"":"ghost"}`} onClick={()=>setTpl("short")}>Short</button>
                <button className={`btn small ${tpl==="detailed"?"":"ghost"}`} onClick={()=>setTpl("detailed")}>Detailed</button>
              </div>
            </div>
            <a className="btn" href={composeHref} target="_blank" rel="noreferrer">Compose</a>
          </div>
        </div>

        <p className="muted">Pro tip: from the analysis page, click <b>Download summary</b> and attach it to your email.</p>
        <div className="grid" style={{gridTemplateColumns:"1fr"}}>
          <Link className="btn ghost" href="/analyze">Back to analysis</Link>
        </div>
      </section>
    </main>
  );
}
