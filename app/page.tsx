"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import Wordmark from "../components/Wordmark";
import { getOrCreateAeUserId } from "lib/user-id"; // 👈 nouveau


/** lightweight analytics shim (works with Plausible or GA4 if present) */
function track(event: string, props?: Record<string, any>) {
  try {
    if (typeof window === "undefined") return;
    (window as any).plausible?.(event, { props });
    (window as any).gtag?.("event", event, props || {});
  } catch {}
}

/* =========================================================
   GLASS DEMO (UI-only polish)
   ========================================================= */
type DemoState = {
  cracks: Array<{ x: number; y: number; rays: number }>;
  total: number;
  drivable: boolean | null;
  actionTitle: string | null;
  actionBullets: string[];
  urgency: string | null;
  urgencyNote: string | null;
};

const USD = (n: number) =>
  Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(
    Math.max(0, Math.round(n))
  );

/** Pricing model (same outputs as before) */
function computeOutcome(clicks: number): Omit<DemoState, "cracks"> {
  if (clicks <= 0) {
    return {
      total: 0,
      drivable: null,
      actionTitle: null,
      actionBullets: [],
      urgency: null,
      urgencyNote: null,
    };
  }
  if (clicks <= 3) {
    const parts = 99;
    const resin = 30;
    return {
      total: parts + resin,
      drivable: true,
      actionTitle: "Resin chip repair",
      actionBullets: ["Windshield chip repair · $99", "Clean & cure resin · $30"],
      urgency: "Can wait",
      urgencyNote: "Monitor for spread.",
    };
  } else if (clicks <= 6) {
    const glass = 480;
    const labor = 180;
    return {
      total: glass + labor,
      drivable: true,
      actionTitle: "Windshield replacement",
      actionBullets: ["Glass + supplies · $480", "Labor · $180"],
      urgency: "Soon",
      urgencyNote: "Cracks can spread quickly.",
    };
  } else {
    const glass = 520;
    const labor = 220;
    return {
      total: glass + labor,
      drivable: false,
      actionTitle: "Windshield replacement",
      actionBullets: ["Glass + supplies · $520", "Labor · $220"],
      urgency: "ASAP",
      urgencyNote: "Visibility & structure compromised.",
    };
  }
}

function GlassDemo() {
  const [state, setState] = useState<DemoState>({
    cracks: [],
    ...computeOutcome(0),
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // redraw on cracks + resize (so desktop ratio applies)
  useEffect(() => {
    const onResize = () => setState((s) => ({ ...s }));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // draw cracks (subtle, realistic hairlines)
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = containerRef.current;
    if (!canvas || !wrap) return;

    const rect = wrap.getBoundingClientRect();
    const dpr = Math.max(1, Math.floor(window.devicePixelRatio || 1));

    // Desktop uses a wider (windshield-like) ratio, mobile keeps taller ratio
    const isDesktop = typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
    const ratio = isDesktop ? 0.42 : 0.62;

    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.width * ratio * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.width * ratio;

    // glass background
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#0e1a24");
    g.addColorStop(1, "#0a131b");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // rim + inner shadow
    ctx.strokeStyle = "rgba(255,255,255,.06)";
    ctx.lineWidth = 2;
    const r = 14;
    roundRect(ctx, 6, 6, w - 12, h - 12, r);
    ctx.stroke();

    // reflection
    const rg = ctx.createLinearGradient(0, 0, 0, h);
    rg.addColorStop(0, "rgba(255,255,255,.06)");
    rg.addColorStop(0.2, "rgba(255,255,255,0)");
    ctx.fillStyle = rg;
    roundRect(ctx, 12, 10, w - 24, 18, 8, true);

    // cracks
    for (const c of state.cracks) drawCrack(ctx, c.x * w, c.y * h, c.rays);

    // helper when empty
    if (state.cracks.length === 0) {
      ctx.fillStyle = "rgba(220,235,255,.9)";
      ctx.font = "600 14px ui-sans-serif,system-ui,Segoe UI,Roboto,Inter,Arial";
      ctx.textAlign = "center";
      ctx.fillText("Tap to add damage", w / 2, h / 2);
      ctx.font = "500 12px ui-sans-serif,system-ui,Segoe UI,Roboto,Inter,Arial";
      ctx.fillStyle = "rgba(200,220,255,.7)";
      ctx.fillText("Demo only, not a real quote", w / 2, h / 2 + 18);
    }
  }, [state.cracks]);

  const addCrack = (evt: React.MouseEvent) => {
    const box = canvasRef.current?.getBoundingClientRect();
    if (!box) return;
    const x = (evt.clientX - box.left) / box.width;
    const y = (evt.clientY - box.top) / box.height;
    const rays = 5 + Math.floor(Math.random() * 4);
    const nextCracks = [...state.cracks, { x, y, rays }];
    const outcome = computeOutcome(nextCracks.length);
    setState({ ...state, cracks: nextCracks, ...outcome });
    track("glass_demo_add_crack", { count: nextCracks.length });
  };

  const reset = () => setState({ cracks: [], ...computeOutcome(0) });

  const pill = useMemo(() => {
    if (state.drivable === null) return "—";
    return state.drivable ? "Yes" : "No";
  }, [state.drivable]);

  return (
    <section className="section">
      <div className="container">
        <div className="glassCard">
          <div className="glassTop">
            <div className="meta">
              <small className="muted">Estimated total</small>
              <div className="price">{USD(state.total)}</div>
            </div>
            <div className={`pill ${state.drivable === false ? "bad" : state.drivable ? "good" : ""}`}>
              Drivable <b className="pillVal">{pill}</b>
            </div>
          </div>

          <div className="glassGrid">
            <div className="tile">
              <small className="muted">Likely action</small>
              {state.actionTitle ? (
                <div className="action">
                  <b>{state.actionTitle}</b>
                  <ul>
                    {state.actionBullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <Shimmer lines={2} />
              )}
            </div>

            <div className="tile">
              <small className="muted">Urgency</small>
              {state.urgency ? (
                <div className="urgency">
                  <b>{state.urgency}</b>
                  <div className="note">{state.urgencyNote}</div>
                </div>
              ) : (
                <Shimmer lines={1} />
              )}
            </div>
          </div>

          <div className="glassStageWrap">
            <div ref={containerRef} className="glassStage">
              <canvas ref={canvasRef} className="glassCanvas" onClick={addCrack} />
            </div>
          </div>

          <div className="glassBtns">
            <button className="btn ghost small" onClick={reset}>Reset</button>
            <Link href="/analyze?tier=photo" className="btn small primary" onClick={() => track("home_cta_click_photo_demo")}>
              Start my real estimate
            </Link>
          </div>

          <p className="tiny muted center">Demo only, not a real quote. Your estimate will reflect your photo &amp; city.</p>
        </div>
      </div>
    </section>
  );
}

/* helpers */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fillOnly = false
) {
  const rr = (radius: number) => Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  const rad = rr(r);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
  if (fillOnly) ctx.fill();
}

function drawCrack(ctx: CanvasRenderingContext2D, cx: number, cy: number, rays: number) {
  ctx.save();
  ctx.shadowColor = "rgba(255,90,90,.25)";
  ctx.shadowBlur = 12;
  ctx.fillStyle = "rgba(255,90,90,.15)";
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + Math.random() * 0.2;
    const len = 28 + Math.random() * 26;
    const kinks = 2 + Math.floor(Math.random() * 2);
    let x0 = cx, y0 = cy;
    for (let k = 1; k <= kinks; k++) {
      const t = k / kinks;
      const jitter = (Math.random() - 0.5) * 6;
      const x = cx + Math.cos(a) * (len * t) + Math.cos(a + Math.PI / 2) * jitter;
      const y = cy + Math.sin(a) * (len * t) + Math.sin(a + Math.PI / 2) * jitter;

      ctx.strokeStyle = "rgba(255,110,110,.85)";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x, y);
      ctx.stroke();

      ctx.strokeStyle = "rgba(255,180,180,.45)";
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x0 + 0.5, y0 + 0.5);
      ctx.lineTo(x + 0.5, y + 0.5);
      ctx.stroke();

      x0 = x; y0 = y;
    }
  }
}

function Shimmer({ lines = 1 }: { lines?: number }) {
  return (
    <div className="shim">
      {Array.from({ length: lines }).map((_, i) => (
        <span key={i} className="shimLine" />
      ))}
    </div>
  );
}

/* =========================================================
   HOME
   ========================================================= */
export default function Home() {
  // --- Mini système de "compte" côté client ---
  const [userId, setUserId] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [credits, setCredits] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    // 1) On récupère / crée l'ID utilisateur local (même logique que /analyze)
    const id = getOrCreateAeUserId();
    setUserId(id);

    // 2) On va chercher les crédits + email déjà associés à cet ID
    (async () => {
      try {
        const res = await fetch(`/api/credits/status?user_id=${id}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (data?.email) setEmail(String(data.email));
        if (typeof data?.credits === "number") setCredits(Number(data.credits));
      } catch {
        // silencieux si ça plante, la Home reste utilisable
      }
    })();
  }, []);

  const handleAccountSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !email) return;
    setSaving(true);
    setMessage(null);
    try {
      await fetch("/api/identity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId, email }),
      });
      setMessage("Account linked. Your credits will follow this email.");
    } catch {
      setMessage("Could not save email. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="home">
      {/* HERO */}
      <section className="section hero">
        <div className="container hero-grid">
          <div className="copy">
            <div aria-hidden="true" style={{ opacity: 0.9, marginBottom: 6 }}>
          <Wordmark size="1.25rem" className="brandline gradient" />
            </div>

            <h1 className="h1">
              Point. <span className="accent">Snap.</span> Instant Estimate.
            </h1>

            <p className="sub">
              Turn a single photo into a clear, line-item repair quote with localized labor rates.
              Clean, fast, and made for mobile.
            </p>

            <div className="cta">
              <Link
                href="/analyze?tier=photo"
                className="btn primary"
                prefetch
                onClick={() => track("home_cta_click_photo")}
              >
                Start estimate
              </Link>
              <Link
                href="/analyze?tier=video"
                className="btn ghost"
                prefetch
                onClick={() => track("home_cta_click_video")}
              >
                Pro video scan
              </Link>
            </div>

            <p className="micro">
              <b>Pricing</b> uses city-level labor rates, typical parts lists and paint assumptions.{" "}
              <Link href="/faq" className="u">Learn how pricing works</Link>.
            </p>

            <div className="heroChips">
  <span className="pill">⚡ Realtime</span>
  <span className="pill">🧭 City pricing</span>
  <span className="pill">🔍 Transparent</span>
            </div>
          </div>

          <div className="visual">
            <HeroCar />
          </div>
        </div>
      </section>

      {/* INTERACTIVE DEMO */}
      <GlassDemo />

      {/* WHY TRUST US */}
      <section className="section trust">
        <div className="container cards">
          <article className="card">
            <h3>⚡ Fast by design</h3>
            <p>Under 10 seconds for most photos.</p>
          </article>
          <article className="card">
            <h3>📱 Mobile-first</h3>
            <p>Shoot, upload and view everything on your phone.</p>
          </article>
          <article className="card">
            <h3>🧾 Transparent line items</h3>
            <p>No magic number. See labor, Parts and Paint per Part.</p>
          </article>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="section strip">
        <div className="container strip-grid">
          <div className="step"><span className="step-num">1</span><h4>Photo estimate</h4><p>Snap one photo. Get a clear, localized, line-item quote in seconds.</p></div>
          <div className="step"><span className="step-num">2</span><h4>Pro video deep scan</h4><p>Record a short walk-around video for a richer breakdown + downloadable report.</p></div>
          <div className="step"><span className="step-num">3</span><h4>Beat the total</h4><p>Send to shops and let them compete to save you money.</p></div>
        </div>
      </section>

      {/* PRICING */}
      <section className="section">
        <div className="container pricing">
          <h3 className="h3">Simple pricing</h3>
          <div className="pricingGrid">
            <div className="pCard"><h4>Photo estimate</h4><ul><li>Line-item breakdown</li><li>City labor rates</li><li>Pay per analysis</li></ul></div>
            <div className="pCard"><h4>Pro video</h4><ul><li>Deeper damage scan</li><li>Audio + context</li><li>Downloadable report</li><li>Pay per analysis (+ packs)</li></ul></div>
          </div>

          <div className="pricingCta">
            <div className="cta" style={{ maxWidth: 560 }}>
              <Link href="/analyze?tier=photo" className="btn primary" onClick={() => track("home_cta_click_photo_pricing")}>Start estimate</Link>
              <Link href="/analyze?tier=video" className="btn ghost" onClick={() => track("home_cta_click_video_pricing")}>Pro video scan</Link>
            </div>
          </div>
        </div>
      </section>


            {/* ACCOUNT / LOGIN STRIP */}
      <section className="section" id="account">
        <div className="container">
          <div className="accountStrip">
            <div className="accountCopy">
              <h3>Save your credits</h3>
              <p>
                Link an email so you can recover your estimates and credits on any device.
              </p>
              {credits != null && (
                <p className="accountMeta">
                  Current device:{" "}
                  <strong>{credits}</strong> credit{credits === 1 ? "" : "s"} available
                </p>
              )}
            </div>

            <form className="accountForm" onSubmit={handleAccountSave}>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input"
              />
              <button
                type="submit"
                className="btn small primary"
                disabled={saving}
              >
                {saving ? "Saving…" : email ? "Save email" : "Create account"}
              </button>
              {message && (
                <p className="micro" style={{ marginTop: 4 }}>
                  {message}
                </p>
              )}
            </form>
          </div>
        </div>
      </section>


      {/* HOW DRIVERS USE IT */}
      <section className="section">
        <div className="container howUse card">
          <h3>How drivers use AeroEstimate</h3>
          <ol className="useList">
            <li>Snap a photo</li>
            <li>Get the estimate</li>
            <li>Email 3–5 shops and ask: “Can you beat this total?”</li>
          </ol>
          <p className="micro">Most shops will match or beat a clear, itemized estimate to win your business.</p>
        </div>
      </section>

      {/* PRIVACY */}
      <section className="section">
        <div className="container">
          <div className="privacyStrip">
            <span>🔒 Privacy: photos are only processed to generate your estimate. You’re in control and we don’t sell your data. </span>
            <Link href="/privacy" className="u">See our privacy policy</Link>.
          </div>
        </div>
      </section>

      <Footer />

      <style jsx>{styles}</style>
    </main>
  );
}

/* CAR */
function HeroCar() {
  return (
    <div className="carWrap" aria-label="Fast repair animation">
      <svg viewBox="0 0 360 180" className="carSvg" role="img">
        <title>AeroEstimate quick car animation</title>
        <defs>
          <linearGradient id="g1" x1="0" x2="1">
            <stop offset="0%" stopColor="#0ea5ff" />
            <stop offset="100%" stopColor="#12d1a6" />
          </linearGradient>
        </defs>
        <rect x="0" y="120" width="360" height="6" fill="url(#g1)" opacity=".35" />
        <g className="car" transform="translate(0,0)">
          <rect x="100" y="78" rx="8" ry="8" width="120" height="34" fill="#0e1722" stroke="#2a3a52" />
          <rect x="118" y="70" rx="6" ry="6" width="58" height="22" fill="#122133" />
          <g className="wrench"><path d="M0 0 l10 10 l-6 6 l-10 -10 z" fill="#12d1a6" transform="translate(210 70)" /></g>
          <g className="wheel" transform="translate(120 112)"><circle r="10" fill="#0b1118" stroke="#284056" /><circle r="4" fill="#3ea3ff" /></g>
          <g className="wheel" transform="translate(200 112)"><circle r="10" fill="#0b1118" stroke="#284056" /><circle r="4" fill="#3ea3ff" /></g>
        </g>
      </svg>
    </div>
  );
}

/* FOOTER */
function Footer() {
  return (
    <footer className="footer">
      <div className="container foot">
        <div className="footBrand">
          <div className="brandline gradient" aria-label="AeroEstimate">AeroEstimate</div>
          <p className="tagline">Snap a photo → get a transparent, line-item repair estimate optimized for mobile.</p>
          <p className="contact">Contact: <a href="mailto:support@aeroestimate.app">support@aeroestimate.app</a></p>
        </div>
        <nav className="footLinks">
          <div><h5>Product</h5><ul><li><Link href="/how-it-works">How it works</Link></li><li><Link href="/faq">FAQ</Link></li></ul></div>
          <div><h5>Company</h5><ul><li><Link href="/about">About</Link></li><li><Link href="/partners">Partnerships</Link></li><li><Link href="/contact">Contact</Link></li></ul></div>
          <div><h5>Legal</h5><ul><li><Link href="/privacy">Privacy</Link></li><li><Link href="/disclaimer">Disclaimer &amp; Liability</Link></li><li><Link href="/terms">Terms</Link></li></ul></div>
        </nav>
      </div>
      <div className="container footBottom"><small>© {new Date().getFullYear()} AeroEstimate</small></div>
    </footer>
  );
}

/* =====================  CSS  ===================== */
const styles = /* css */ `
:root{
  --bg:#070b10; --panel:#0b1118; --edge:#1a2432; --txt:#eef3fb; --muted:#9fb1c6;
  --blue:#0ea5ff; --mint:#12d1a6;
}
*{box-sizing:border-box}
html,body{background:var(--bg); color:var(--txt); -webkit-font-smoothing:antialiased; text-rendering:optimizeLegibility}
.home{min-height:100dvh; display:flex; flex-direction:column}

/* layout helpers */
.container{max-width:1120px; margin:0 auto; padding:18px 16px}
.section{padding:14px 0}

.brandline{font-weight:900; letter-spacing:.2px; font-size:1rem; opacity:.95}

/* hero */
.hero{padding-top:10px}
.hero-grid{display:grid; gap:18px; grid-template-columns:1fr}
.h1{margin:2px 0 6px; font-weight:900; line-height:1.02; font-size:clamp(28px, 8vw, 56px); letter-spacing:.2px}
.accent{
  background:linear-gradient(90deg, var(--blue), var(--mint));
  -webkit-background-clip:text; background-clip:text; color:transparent;
  -webkit-text-fill-color: transparent;  /* iOS Safari fix */
}
.sub{color:var(--muted); margin:0 0 12px; max-width:60ch; font-size:clamp(14px, 3.8vw, 18px); line-height:1.5}
.cta{display:grid; grid-template-columns:1fr; gap:8px; width:100%; max-width:460px}
.btn{display:inline-flex; align-items:center; justify-content:center; gap:8px; border-radius:12px; padding:13px 16px; border:1px solid var(--edge); font-weight:800; text-decoration:none; font-size:16px}
.primary{color:white; background:linear-gradient(180deg, var(--blue), #1d75d6); border-color:#275c9c}
.ghost{background:#0b1016; color:var(--txt)}
.small{height:42px}
.micro{color:var(--muted); font-size:12px; margin:8px 0 0}
.u{ text-decoration: underline; text-underline-offset: 2px; }
.badges{display:flex; gap:8px; margin:10px 0 0; padding:0; list-style:none; flex-wrap:wrap}
.badges li{background:rgba(255,255,255,.05); border:1px solid var(--edge); border-radius:999px; padding:7px 10px; font-weight:700; font-size:13px}
.visual{display:grid; gap:12px}

/* ===== GLASS DEMO ===== */
.glassCard{
  border:1px solid var(--edge);
  background: radial-gradient(140% 120% at 25% -20%, #0c141d, #0a1016 60%);
  border-radius:16px; padding:14px;
  /* ↓ center + keep modest width on large screens */
  max-width: 560px; margin-left:auto; margin-right:auto;
}
@media (min-width: 1200px){
  .glassCard{ max-width: 520px; }
}

.glassTop{display:flex; align-items:center; justify-content:space-between; gap:10px}
.meta .price{font-weight:900; font-size:22px; letter-spacing:.2px}
.pill{display:inline-flex; align-items:center; gap:6px; padding:6px 10px; border-radius:999px; font-weight:800; border:1px solid #243347; background:#0e1621; color:#cfe4ff}
.pill.good{border-color:#183d2b; background:#0f1a16; color:#96f3c1}
.pill.bad{border-color:#4f1a1f; background:#2a1012; color:#ff9191}
.pillVal{padding-left:2px}

.glassGrid{display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:10px}
.tile{border:1px solid #213044; background:#0c1219; border-radius:12px; padding:10px}
.tile b{font-size:15px}
.tile .note{color:var(--muted); font-size:12px; margin-top:2px}
.tile ul{margin:6px 0 0; padding-left:18px; color:var(--muted);}

.glassStageWrap{margin-top:10px}
.glassStage{position:relative; width:100%; border:1px solid #233347; border-radius:14px; background:#071119; padding:8px}
.glassCanvas{width:100%; height:auto; display:block; border-radius:10px; cursor:crosshair}

/* Buttons under canvas */
.glassBtns{display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:10px}
/* slightly smaller text to avoid overflow */
.glassBtns .btn.small{font-size:14px; padding:12px 14px; line-height:1.1; white-space:normal}
/* On very narrow phones, stack buttons to prevent overflow */
@media (max-width: 380px){
  .glassBtns{ grid-template-columns: 1fr; }
}

.center{text-align:center}

.shim{display:grid; gap:6px; margin-top:4px}
.shimLine{height:10px; border-radius:6px; overflow:hidden; background:linear-gradient(90deg, rgba(255,255,255,.06), rgba(255,255,255,.02), rgba(255,255,255,.06)); animation: shimmer 1.2s linear infinite}
@keyframes shimmer{0%{background-position:-120px 0}100%{background-position:120px 0}}

.muted{color:var(--muted)}

/* TRUST row */
.cards{display:grid; gap:12px; grid-template-columns:1fr}
.card{background:linear-gradient(180deg, rgba(255,255,255,.03), rgba(255,255,255,.015)); border:1px solid var(--edge); border-radius:14px; padding:14px}
.card h3{margin:0 0 4px; font-size:16px}
.card p{margin:0; color:var(--muted); font-size:14px}

/* strip steps */
.strip{padding-top:6px}
.strip-grid{display:grid; gap:12px; grid-template-columns:1fr}
.step{background:#0a1016; border:1px solid var(--edge); border-radius:12px; padding:14px}
.step h4{margin:0 0 4px}
.step-num{display:inline-grid; place-items:center; width:24px; height:24px; border-radius:999px; background:linear-gradient(180deg, var(--blue), var(--mint)); color:#04121d; font-weight:900; margin-right:8px}

/* pricing */
.pricing .h3{margin:0 0 8px; font-size:18px; font-weight:900;}
.pricingGrid{display:grid; gap:12px; grid-template-columns:1fr}
.pCard{border:1px solid var(--edge); background:#0a1118; border-radius:12px; padding:12px}
.pCard h4{margin:0 0 6px}
.pCard ul{margin:0; padding-left:18px; color:var(--muted); font-size:14px}
.pricingCta{margin-top:10px}

/* how drivers use it */
.howUse{border:1px solid var(--edge)}
.howUse h3{margin:0 0 6px}
.useList{margin:4px 0 8px; padding-left:18px}

/* privacy strip */
.privacyStrip{display:flex; gap:6px; align-items:center; justify-content:space-between; flex-wrap:wrap;
  border:1px solid var(--edge); background:#0a1016; border-radius:12px; padding:12px}

/* footer */
.footer{margin-top:auto; border-top:1px solid rgba(255,255,255,.06); background:rgba(7,11,16,.6); backdrop-filter:blur(6px)}
.foot{display:grid; grid-template-columns:1fr; gap:18px; padding-top:16px; padding-bottom:8px}
.footBrand .tagline{color:var(--muted); margin:6px 0 0}
.footBrand .contact{color:var(--muted); margin:6px 0 0}
.footLinks{display:grid; gap:16px; grid-template-columns:repeat(3, minmax(0,1fr))}
.footLinks h5{margin:0 0 6px; font-size:13px; color:#bcd2ea}
.footLinks ul{list-style:none; margin:0; padding:0; display:grid; gap:6px; font-size:14px}
.footLinks a{color:var(--muted); text-decoration:none}
.footBottom{display:flex; align-items:center; justify-content:space-between; padding-bottom:14px}

/* car animation */
.carWrap{background:#0a1016; border:1px solid #243347; border-radius:16px; padding:10px}
.carSvg{width:100%; height:auto; display:block}
.car{animation:drive 2.6s ease-in-out infinite}
.wheel{transform-origin:center; animation:spin .9s linear infinite}
.wrench{animation:flash 2.6s ease-in-out infinite}
@keyframes drive{0%{transform:translateX(-80px)} 50%{transform:translateX(40px)} 100%{transform:translateX(-80px)}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes flash{0%,70%{opacity:0; transform:translate(0,0) scale(.8)} 74%{opacity:1; transform:translate(-8px,-6px) scale(1)} 100%{opacity:0; transform:translate(-24px,-12px) scale(1.1)}}
@media (prefers-reduced-motion: reduce){
  .car,.wheel,.wrench{animation:none !important}
}

/* larger screens */
@media (min-width: 780px){
  .hero-grid{grid-template-columns:1.1fr .9fr; align-items:center}
  .cta{grid-template-columns:auto auto}
  .strip-grid{grid-template-columns:repeat(3, minmax(0,1fr))}
  .pricingGrid{grid-template-columns:1fr 1fr}
  .foot{grid-template-columns:1.6fr 1fr}
}
@media (min-width: 960px){
  .glassGrid{grid-template-columns:2fr 1fr}
}
@media (min-width: 1100px){ .h1{font-size:64px} }

/* account / login strip */
.accountStrip{
  display:flex;
  flex-direction:column;
  gap:10px;
  border:1px solid var(--edge);
  background:#0a1016;
  border-radius:12px;
  padding:12px;
}
.accountCopy h3{
  margin:0 0 4px;
  font-size:16px;
}
.accountCopy p{
  margin:0;
  color:var(--muted);
  font-size:14px;
}
.accountMeta{
  margin-top:4px;
  font-size:13px;
  color:var(--muted);
}
.accountForm{
  display:grid;
  grid-template-columns:1fr;
  gap:8px;
}
.accountForm .input{
  width:100%;
}
@media (min-width:720px){
  .accountStrip{
    flex-direction:row;
    align-items:center;
    justify-content:space-between;
  }
  .accountForm{
    grid-template-columns:minmax(0,1.4fr) auto;
    align-items:center;
  }
}


/* gradient helper */
.gradient{
  background: linear-gradient(90deg, var(--blue), var(--mint));
  -webkit-background-clip: text; background-clip:text; color: transparent;
  -webkit-text-fill-color: transparent;  /* iOS Safari fix */
}

`;
