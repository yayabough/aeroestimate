"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import VehiclePicker from "../components/VehiclePicker";
import AutoSpinner from "../components/AutoSpinner";
import CountUp from "../components/CountUp";
import Skeleton from "../components/Skeleton";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import { getOrCreateAeUserId } from "lib/user-id";
import PaywallOverlay from "components/PaywallOverlay"; 

// PATCH 1 — Confetti helper (inline)
type ConfettiOpts = {
  durationMs?: number; particleCount?: number; spread?: number; colors?: string[]; angleDeg?: number;
  origin?: { x: number; y: number };
};
function fireConfetti(opts: ConfettiOpts = {}) {
  const { durationMs=1400, particleCount=160, spread=70, colors=["#4da3ff","#19d1a5","#7cf7a0","#ffd166","#ff6b6b"],
          angleDeg=90, origin={x:.5,y:.9} } = opts;
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;";
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d")!;
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const resize = () => { canvas.width = Math.floor(canvas.clientWidth*dpr); canvas.height = Math.floor(canvas.clientHeight*dpr); };
  resize(); window.addEventListener("resize", resize);
  const rad = (d:number)=>d*Math.PI/180, cx = canvas.width*origin.x, cy = canvas.height*origin.y;
  const parts = new Array(particleCount).fill(0).map((_,i)=>({ x:cx,y:cy, vx:Math.cos(rad(angleDeg+(Math.random()-.5)*spread))*(8+Math.random()*9)*dpr,
    vy:-Math.sin(rad(angleDeg+(Math.random()-.5)*spread))*(8+Math.random()*9)*dpr, g:.22*dpr, s:(3+Math.random()*4)*dpr,
    r:Math.random()*Math.PI, vr:(Math.random()-.5)*.2, color:colors[i%colors.length], life:0 }));
  const start = performance.now(); let raf=0; (function tick(t:number){ const dt=Math.min(32, t-(parts as any)._prev||16)/16.7; (parts as any)._prev=t;
    ctx.clearRect(0,0,canvas.width,canvas.height); parts.forEach(p=>{ p.life+=dt; p.x+=p.vx*dt; p.y+=p.vy*dt; p.vy+=p.g*dt; p.r+=p.vr*dt;
      ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.r); ctx.fillStyle=p.color; ctx.fillRect(-p.s/2,-p.s/2,p.s,p.s); ctx.restore(); });
    if (t-start<durationMs) raf=requestAnimationFrame(tick); else { cancelAnimationFrame(raf); window.removeEventListener("resize",resize); canvas.remove(); }
  })(start);
}

/** analytics shim */
function track(event: string, props?: Record<string, any>) {
  try {
    if (typeof window === "undefined") return;
    (window as any).plausible?.(event, { props });
    (window as any).gtag?.("event", event, props || {});
  } catch {}
}

/* ───────────────────────── Types ───────────────────────── */
type CurrencyCode = "USD" | "CAD";
type LineItem = {
  part: string;
  action: string;
  laborHours?: number;
  partsCost?: number;
  paintUSD?: number;
  lineTotal?: number;
  why?: string;
  partsExplain?: string;
};

type Analysis = {
  id: string; summary: string; city?: string | null; laborRate: number;
  lineItems: LineItem[];
  totals: { laborUSD: number; partsUSD: number; paintUSD: number; subtotal: number; contingency: number; estimatedTotal: number; };
  vehicle?: { make?: string; model?: string; year?: number; vin?: string | null };
  pricing?: { currency: CurrencyCode } | undefined;
  currency?: CurrencyCode;
  drivable?: boolean; prognosis?: any;
  detections?: Array<{ component?: string; label?: string; damage?: string; type?: string; confidence?: number }>;
};
type PickMMY = Partial<{ make: string; model: string; year: number }> & { vin?: string };

/** Differential scenarios must come from OpenAI via /api/differential */
type DifferentialScenario = {
  id: string;
  title: string;                    // short cause label, e.g., "Drive-Start Control: module"
  probability: number;              // 0..1
  lowUSD: number;                   // min expected total for this cause
  highUSD: number;                  // max expected total for this cause
  parts?: string[];                 // optional major parts
  laborHours?: number;              // optional labor
  notes?: string;                   // short note why this is plausible
};

type ZeroPossible = {
  lowUSD: number;
  highUSD: number;
  reason: string;
};

type DiffBand = {
  minUSD: number;
  p10USD: number;
  p50USD: number;
  p90USD: number;
  maxUSD: number;
};


async function fetchCreditsStatus(userId: string) {
  const r = await fetch(`/api/credits/status?user_id=${userId}`, { cache: "no-store" });
  return r.json() as Promise<{ ok:boolean; credits:number; pass_unlimited:boolean; email?: string }>;
}

async function consumeOneCredit(userId: string) {
  const r = await fetch(`/api/credits/use`, { method:"POST", headers:{ "Content-Type":"application/json" }, body: JSON.stringify({ user_id: userId }) });
  return r.json() as Promise<{ ok:boolean; used:boolean }>;
}
async function startCheckout(product:"photo"|"video", qty:1|3|6, userId:string) {
  // PATCH 2 — marquer qu'on revient d'un achat pour auto-unlock
  try { sessionStorage.setItem("ae_pending_unlock", "1"); } catch {}
  const r = await fetch(`/api/checkout`, { method:"POST", headers:{ "Content-Type":"application/json" }, body: JSON.stringify({ product, qty, user_id:userId }) });
  const d = await r.json();
  if (!d?.ok || !d?.url) throw new Error(d?.error || "checkout failed");
  window.location.href = d.url as string;
}

/* ───────────────────── Helpers & constants ───────────────────── */
const FX_USD_CAD = 1.35;
//const PHOTO_PRICE_USD = 2.99;
//const VIDEO_PRICE_USD = 9.99; // placeholder for later

// Narrow symbols (prevents "US"/"CA" postfix squeeze)
const fmt = (n: number | undefined, cur: CurrencyCode) =>
  typeof n === "number" && isFinite(n)
    ? new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: cur,
        currencyDisplay: "narrowSymbol",
        maximumFractionDigits: 2,
      }).format(n)
    : "—";

function convert(amount: number, from: CurrencyCode, to: CurrencyCode): number {
  if (!isFinite(amount)) return 0;
  if (from === to) return amount;
  return from === "USD" && to === "CAD" ? amount * FX_USD_CAD : amount / FX_USD_CAD;
}

const readAsDataURL = (file: File) => new Promise<string>((resolve, reject) => {
  const fr = new FileReader(); fr.onerror = (e) => reject(e); fr.onload = () => resolve(String(fr.result)); fr.readAsDataURL(file);
});

async function downscaleToJpeg(dataUrl: string, maxW = 1600, maxH = 1600, quality = 0.9): Promise<string> {
  try {
    const img = new Image(); img.src = dataUrl; await img.decode();
    let { width, height } = img; const ratio = Math.min(1, maxW / width, maxH / height);
    if (ratio < 1) { width = Math.round(width * ratio); height = Math.round(height * ratio); }
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d"); if (!ctx) return dataUrl; ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", quality);
  } catch { return dataUrl; }
}

/* ─────────── Phase 1 helpers ─────────── */
const toPct = (n?: number) => (typeof n === "number" && isFinite(n)) ? Math.round(n * 100) : null;
function extractGrowth(prognosis?: any): { h24: number; d7: number; d30: number; m3: number; m6: number; y1: number; } | null {
  const g = prognosis?.costGrowth; if (!g) return null;
  return { h24: Number(g.h24 ?? 0), d7: Number(g.d7 ?? 0), d30: Number(g.d30 ?? 0), m3: Number(g.m3 ?? 0), m6: Number(g.m6 ?? 0), y1: Number(g.y1 ?? 0) };
}
function tidyCause(whyRaw?: string, li?: LineItem): string {
  if (!whyRaw && !li) return "";
  let s = (whyRaw || "")
    .replace(/\[.*?\]/g, " ").replace(/[—–-]/g, " ").replace(/\bmedian\b.*?(?=($|\.|,))/gi, " ")
    .replace(/\(\s*inferred\s*\)/gi, " ").replace(/\b(?:USD|CAD)\s*\$?\d+(?:[.,]\d{2})?\b/gi, " ")
    .replace(/\d+\s*[xh×]\s*\$?\d+\/?h/gi, " ").replace(/\s{2,}/g, " ").trim();
  if (!s && li?.part) {
    const p = li.part.toLowerCase();
    if (/windshield|glass/.test(p)) return "Glass damage identified; replacement recommended.";
    if (/transmission|gearbox/.test(p)) return "Transmission housing damage identified; replacement recommended.";
    if (/roof|pillar|front[-\s]?end|frame|unibody/.test(p)) return "Structural damage noted; repair advised.";
  }
  return s;
}

/* ---- ffmpeg.wasm loader ---- */
let _ffmpeg: FFmpeg | null = null;
async function getFFmpeg(): Promise<FFmpeg> {
  if (_ffmpeg) return _ffmpeg;
  const ffmpeg = new FFmpeg(); const V = "0.12.6";
  const CANDIDATE_BASES = [
    `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${V}/dist/umd`,
    `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${V}/dist`,
    `https://unpkg.com/@ffmpeg/core@${V}/dist/umd`,
    `https://unpkg.com/@ffmpeg/core@${V}/dist`,
  ];
  let lastErr: unknown = null;
  for (const base of CANDIDATE_BASES) {
    try {
      const coreURL = await toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript");
      const wasmURL = await toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm");
      await ffmpeg.load({ coreURL, wasmURL }); _ffmpeg = ffmpeg; return ffmpeg;
    } catch (e) { lastErr = e; }
  }
  throw new Error("Could not load ffmpeg.wasm core from CDN (tried jsDelivr & unpkg). Check network/CORS and try again.");
}

/** Extract up to N frames (fps=1) + mono 16kHz wav from a short video file */
async function extractFramesAndAudioFromVideo(
  file: File,
  opts: { maxFrames?: number; scaleW?: number; quality?: number } = {}
): Promise<{ frames: string[]; audioBase64?: string; durationSec: number }> {
  const { maxFrames = 8, scaleW = 1280, quality = 3 } = opts;
  const ffmpeg = await getFFmpeg(); await ffmpeg.writeFile("in.mp4", await fetchFile(file));
  try { await ffmpeg.exec(["-i","in.mp4","-hide_banner"]); } catch {}
  await ffmpeg.exec(["-i","in.mp4","-vf", `fps=1,scale=${scaleW}:-2`, "-q:v", String(quality), "-vframes", String(maxFrames), "frame_%02d.jpg"]);
  await ffmpeg.exec(["-i","in.mp4","-vn","-ac","1","-ar","16000","audio.wav"]);
  const frames: string[] = [];
  for (let i = 1; i <= maxFrames; i++) {
    const name = `frame_${String(i).padStart(2,"0")}.jpg`;
    try { const u8 = await ffmpeg.readFile(name); const b64 = Buffer.from(u8 as Uint8Array).toString("base64"); frames.push(`data:image/jpeg;base64,${b64}`); }
    catch { break; }
  }
  let audioBase64: string | undefined;
  try { const au = await ffmpeg.readFile("audio.wav"); audioBase64 = Buffer.from(au as Uint8Array).toString("base64"); } catch {}
  return { frames, audioBase64, durationSec: 0 };
}

/* UI helpers */
function niceCostLine(li: LineItem, laborRate: number, fmtUI: (n: number)=>string) {
  const hours = li.laborHours ?? 0; const labor = hours * (laborRate || 0);
  const parts = li.partsCost || 0; const paint = li.paintUSD || 0;
  const chunks: string[] = []; if (hours) chunks.push(`Labor ~${hours}h`); if (labor) chunks.push(fmtUI(labor));
  if (parts) chunks.push(`Parts ${fmtUI(parts)}`); if (paint) chunks.push(`Paint ${fmtUI(paint)}`);
  return chunks.length ? chunks.join(" • ") : "No parts cost; labor only";
}
const RULES_BY_REGION: Record<string,string> = {
  QC: "Driving with an obstructed windshield can be ticketed (visibility).",
  ON: "Obstructed windshield is an offence; fix as soon as possible.",
  MA: "Cracked windshield that obstructs view can lead to a citation.",
  DEFAULT: "Obstructed windshield can be a traffic offence; repair promptly.",
};
function jurisdictionHint(city?: string | null): string | null {
  const c = (city || "").toLowerCase();
  if (/\bmontreal|qc|québec|quebec\b/.test(c)) return RULES_BY_REGION.QC;
  if (/\btoronto|on|ontario\b/.test(c)) return RULES_BY_REGION.ON;
  if (/\bboston|ma|massachusetts\b/.test(c)) return RULES_BY_REGION.MA;
  return RULES_BY_REGION.DEFAULT;
}
function deriveBulletsFromParts(a?: Analysis | null): string[] {
  if (!a) return [];
  const parts = (a.lineItems || []).map(li => (li.part || "").toLowerCase());
  const hasGlass = parts.some(p => /windshield|glass/.test(p));
  const hasStructure = parts.some(p => /(pillar|roof|front[-\s]?end|frame|unibody)/.test(p));
  const hasPowertrain = parts.some(p => /(transmission|gearbox|engine|radiator|coolant|oil|powertrain)/.test(p));
  const bullets: string[] = [];
  if (hasGlass) bullets.push("Visibility: windshield/glass damage can obstruct view and attract a ticket.");
  if (hasStructure) bullets.push("Structure: pillar/roof/front-end issues can reduce crash protection.");
  if (hasPowertrain) bullets.push("Powertrain/fluids: leaks or drivetrain issues may worsen with driving.");
  if (!bullets.length) bullets.push("Minor damage can escalate in cost if left unrepaired.");
  return bullets.slice(0, 3);
}
const GLOSSARY: Record<string,string> = {
  "A-pillar": "Front roof support beside the windshield.",
  "B-pillar": "Middle pillar between front and rear doors.",
  "Front End": "Bumper, grille, headlights, hood and adjacent structure.",
  "Quarter panel": "Rear side body panel behind the door.",
  "Rocker panel": "Lower body panel beneath the doors.",
  "Fender": "Body panel over the wheels.",
  "Hood": "Front engine cover.",
  "Roof": "Top body panel.",
  "Windshield": "Front glass, critical for visibility and structure.",
};
function decorateGlossary(label: string): React.ReactNode {
  const keys = Object.keys(GLOSSARY).sort((a,b)=>b.length-a.length); let nodes: React.ReactNode[] = [label];
  for (const term of keys) {
    const next: React.ReactNode[] = [];
    for (const node of nodes) {
      if (typeof node !== "string") { next.push(node); continue; }
      const parts = node.split(new RegExp(`(${term.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")})`, "gi"));
      for (let i=0;i<parts.length;i++) {
        const p = parts[i];
        if (p.toLowerCase() === term.toLowerCase()) next.push(<abbr key={term + i} title={GLOSSARY[term]} style={{ textDecoration: "underline dotted" }}>{p}</abbr>);
        else next.push(p);
      }
    } nodes = next;
  }
  return <>{nodes}</>;
}
function confidenceForLineItem(li: LineItem, detections?: Analysis["detections"]): number | null {
  if (!detections?.length) return null;
  const base = (li.part || "").toLowerCase(); let best: number | null = null;
  for (const d of detections) {
    const label = (d?.component || d?.label || "").toLowerCase(); if (!label) continue;
    if (label.includes(base) || base.includes(label)) {
      const c = typeof d?.confidence === "number" ? d.confidence : null; if (c != null && (best == null || c > best)) best = c;
    }
  }
  return best;
}
function AnimatedPercent({ valuePct, label }: { valuePct: number | null; label: string }) {
  const [disp, setDisp] = useState(0);
  useEffect(() => {
    if (valuePct == null) return; let raf = 0; const start = performance.now(); const dur = 600;
    const step = (t: number) => { const k = Math.min(1, (t - start) / dur); setDisp(Math.round(k * valuePct)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [valuePct]);
  if (valuePct == null) return null;
  return (
    <span className="pill" style={{ background: "#29313a", fontSize: 12, padding: "4px 8px" }} title={`${label}: +${valuePct}% estimated growth if delayed`}>
      {label}: +{disp}%
    </span>
  );
}

/* persist last merged analysis + lock state */
const STORAGE_KEY = "ae_last_analysis_v2";
const LOCK_KEY = "ae_last_locked_v1";

function saveLast(data: any | null, locked?: boolean) {
  try {
    if (!data) {
      sessionStorage.removeItem(STORAGE_KEY);
      sessionStorage.removeItem(LOCK_KEY);
      return;
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    if (typeof locked === "boolean") {
      sessionStorage.setItem(LOCK_KEY, locked ? "1" : "0");
    }
  } catch {}
}

function loadLast() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const payload = JSON.parse(raw);
    const lockedRaw = sessionStorage.getItem(LOCK_KEY);
    const locked = lockedRaw === "1";
    return { ...payload, __locked: locked };
  } catch {
    return null;
  }
}

/* layman one-liners */
function buildLaymanExplainers(a: Analysis, fmtUI: (n: number)=>string): string[] {
  if (!a?.lineItems?.length) return [];
  const items = a.lineItems.slice().sort((x, y) => (y.lineTotal ?? 0) - (x.lineTotal ?? 0)).slice(0, 3);
  return items.map((li) => {
    const hours = li.laborHours ?? 0; const laborCost = (a.laborRate || 0) * hours; const partsCost = li.partsCost || 0;
    const line = li.lineTotal ?? (laborCost + partsCost + (li.paintUSD || 0));
    const cause = tidyCause(li.why, li); const causeChunk = cause ? ` ${cause}` : "";
    return `${li.part}: ${li.action}.${causeChunk} ~${hours}h labor (${fmtUI(laborCost)}) + parts ${fmtUI(partsCost)} ≈ ${fmtUI(line)}`;
  });
}

/* ───────── Urgency: replace Severity with Can wait / Fix soon / ASAP ───────── */
type UrgencyLevel = "can_wait" | "soon" | "asap";
function deriveUrgency(a?: Analysis | null): { level: UrgencyLevel; label: string; note?: string } {
  if (!a) return { level: "can_wait", label: "Can wait" };
  if (a.drivable === false) return { level: "asap", label: "ASAP", note: "High safety risk." };

  const sev = Number((a as any)?.prognosis?.severityScore ?? 0);
  let level: UrgencyLevel = "can_wait";
  if (sev >= 0.66) level = "asap";
  else if (sev >= 0.33) level = "soon";

  const parts = (a.lineItems || []).map(li => (li.part || "").toLowerCase());
  const hasGlass = parts.some(p => /windshield|glass/.test(p));
  const note =
    level === "can_wait" ? (hasGlass ? "Monitor for spread." : "Schedule a repair.") :
    level === "soon"     ? (hasGlass ? "Cracks can spread quickly." : "Fix within ~1–2 weeks.") :
                           "Address immediately.";

  const label = level === "can_wait" ? "Can wait" : level === "soon" ? "Fix soon" : "ASAP";
  return { level, label, note };
}

/* ───────────────────────── Page ───────────────────────── */
/** Wrapper that provides Suspense for useSearchParams bail-out */
export default function AnalyzePage() {
  return (
    <Suspense
      fallback={
        <main className="container pb-safe">
          <section className="card cardGlow">
            <h3 className="cardTitle">Estimate</h3>
            <div style={{ height: 160 }} />
          </section>
        </main>
      }
    >
      <AnalyzePageInner />
    </Suspense>
  );
}

/** Original page body moved here so it can use useSearchParams safely */
function AnalyzePageInner() {
  const searchParams = useSearchParams();
  const tier = searchParams.get("tier") === "video" ? "video" : "photo";
  const proVideoEnabled = tier === "video";

  const [hydrated, setHydrated] = useState(false);
  const [imgDataUrl, setImgDataUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [vehicle, setVehicle] = useState<PickMMY>({});
  const [city,   setCity]    = useState<string>("Montreal");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);

  // NEW: remember last analyzed input to avoid re-calling APIs for same data
  const [lastInputKey, setLastInputKey] = useState<string | null>(null);
  const [lastTier, setLastTier] = useState<"photo" | "video" | null>(null);

  const [displayCurrency, setDisplayCurrency] = useState<CurrencyCode>(() => {
    if (typeof window === "undefined") return "USD";
    const v = localStorage.getItem("ae_display_currency");
    return v === "CAD" || v === "USD" ? (v as CurrencyCode) : "USD";
  });

  // Differential scenarios from OpenAI
  const [differential, setDifferential] = useState<DifferentialScenario[] | null>(null);
  const [diffBand, setDiffBand] = useState<DiffBand | null>(null);
  const [zeroPossible, setZeroPossible] = useState<ZeroPossible | null>(null);

  const [diffLoading, setDiffLoading] = useState(false);
  const [helpOpen, setHelpOpen] = useState<null | "range" | "risk">(null);


  // Credits / Paywall
  const [userId, setUserId] = useState<string>("");
  const [credits, setCredits] = useState<number>(0);
  const [passUnlimited, setPassUnlimited] = useState<boolean>(false);
  const [email, setEmail] = useState<string>("");
  const [locked, setLocked] = useState<boolean>(false);
  const [showPaywall, setShowPaywall] = useState<boolean>(false);

  // auto-unlock after Stripe
  const autoUnlockRef = useRef(false);
  const [confirmDone, setConfirmDone] = useState(false);

  // scroll to results after unlock
  const resultRef = useRef<HTMLDivElement | null>(null);

  // Show overlay only after the first paint of blurred results
  useEffect(() => {
    if (analysis && locked && !showPaywall) {
      const id = requestAnimationFrame(() => setShowPaywall(true));
      return () => cancelAnimationFrame(id);
    }
  }, [analysis, locked]); // not depending on showPaywall


    const handleEmailSave = useCallback(async () => {
    if (!userId || !email) return;
    try {
      await fetch("/api/identity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId, email }),
      });
    } catch {
      // silent fail is OK for now
    }
  }, [userId, email]);


  // Init user + credits and handle Stripe return
  useEffect(() => {
    if (typeof window === "undefined") return;
    const uid = getOrCreateAeUserId();
    setUserId(uid);

       const refresh = async () => {
      try {
        const s = await fetchCreditsStatus(uid);
        setCredits(Number(s?.credits ?? 0));
        setPassUnlimited(!!s?.pass_unlimited);
        if (s?.email) setEmail(String(s.email));
      } catch {}
    };

    refresh();

    (async () => {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("success") === "1") {
        const sid = sp.get("session_id");
        if (sid) {
          try {
            await fetch("/api/checkout/confirm", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ user_id: uid, session_id: sid }),
            }).then(r => r.json()).catch(() => null);
          } catch {}
        }
        setConfirmDone(true);
      } else {
        setConfirmDone(true);
      }
    })();
  }, []);

// After checkout (or pending unlock), restore last result then unlock if credit/pass available
useEffect(() => {
  if (typeof window === "undefined" || !userId) return;

  const sp = new URLSearchParams(window.location.search);
  const cameFromCheckout = sp.get("success") === "1";

  let pending = false;
  try {
    pending = sessionStorage.getItem("ae_pending_unlock") === "1";
  } catch {}

  // 👉 If we did NOT just come back from Stripe AND there is no pending unlock,
  // do NOTHING. This avoids the paywall on a fresh page load.
  if (!cameFromCheckout && !pending) return;

  // If we came from Stripe, wait until the confirm call has finished.
  if (cameFromCheckout && !confirmDone) return;

  (async () => {
    // 1) Restore last result so it can be blurred under the paywall.
    let nextAnalysis = analysis;
    if (!nextAnalysis) {
      const last = loadLast();
      if (last?.analysis) {
        nextAnalysis = last.analysis;
        setAnalysis(last.analysis);
        setImgDataUrl(last.imgDataUrl || null);
        setVehicle(last.vehicle || {});
        setCity(last.city || "");
        if (last.differential) {
          setDifferential(last.differential as DifferentialScenario[]);
        }
        if (last.diffBand) {
          setDiffBand(last.diffBand as DiffBand);
        }
        if (last.zeroPossible) {
          setZeroPossible(last.zeroPossible as ZeroPossible);
        }
        setLocked(last.__locked ?? true);
      }

    }


    // If we still don’t have an analysis, there is nothing to unlock.
    if (!nextAnalysis) {
      try { sessionStorage.removeItem("ae_pending_unlock"); } catch {}
      if (cameFromCheckout) {
        window.history.replaceState({}, "", window.location.pathname);
      }
      return;
    }

    // 2) Refresh credits/pass status after Stripe.
    const s = await fetchCreditsStatus(userId).catch(() => null);
    const hasPass = !!s?.pass_unlimited;
    const haveCredits = Number(s?.credits ?? 0) > 0;
    setCredits(Number(s?.credits ?? 0));
    setPassUnlimited(hasPass);

  if (hasPass) {
  // Purchase gave an unlimited pass → unlock everything.
  setLocked(false);
  setShowPaywall(false);
  fireConfetti();
  resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
} else if (haveCredits) {
  // We have credits → consume one, then unlock.
  const resp = await consumeOneCredit(userId).catch(() => null);
  if (resp?.ok) {
    setCredits((c) => Math.max(0, (c || 0) - 1));
    setLocked(false);
    setShowPaywall(false);
    fireConfetti();
    resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  } else {
    // Could not consume a credit → keep it locked, but DO NOT
    // open the modal directly. Locked + analysis will trigger
    // the [analysis, locked] effect to show the paywall *after* blur.
    setLocked(true);
  }
} else {
  // No pass & no credits → keep it locked.
  setLocked(true);
}


    // Cleanup: no more "pending" and clean URL.
    try { sessionStorage.removeItem("ae_pending_unlock"); } catch {}
    if (cameFromCheckout) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [userId, confirmDone]);

  // currencies / formatters
  const analysisCurrency: CurrencyCode = (analysis?.pricing?.currency || analysis?.currency || "USD") as CurrencyCode;
  const uiCurrency: CurrencyCode = displayCurrency;
  const fmtUI = (amount: number | undefined) =>
    fmt(amount != null ? convert(amount as number, analysisCurrency, uiCurrency) : undefined, uiCurrency);

  useEffect(() => { setHydrated(true); try { localStorage.setItem("ae_lang", navigator.language || "en"); } catch {} }, []);
  useEffect(() => { try { localStorage.setItem("ae_display_currency", displayCurrency); } catch {} }, [displayCurrency]);

  // restore on first load
  useEffect(() => {
    if (!hydrated || analysis) return;
    const last = loadLast();
    if (last?.analysis) {
      setAnalysis(last.analysis);
      setImgDataUrl(last.imgDataUrl || null);
      setVehicle(last.vehicle || {});
      setCity(last.city || "");
      if (last.displayCurrency === "CAD" || last.displayCurrency === "USD") {
        setDisplayCurrency(last.displayCurrency);
      }
      if (last.differential) {
        setDifferential(last.differential as DifferentialScenario[]);
      }
      if (last.diffBand) {
        setDiffBand(last.diffBand as DiffBand);
      }
      if (last.zeroPossible) {
        setZeroPossible(last.zeroPossible as ZeroPossible);
      }
        setLocked(last.__locked ?? true);

    }

  }, [hydrated, analysis]);


  // inputs refs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const videoUploadInputRef = useRef<HTMLInputElement | null>(null);
  const triggerVideoUpload = useCallback(() => videoUploadInputRef.current?.click(), []);
  const triggerFile   = useCallback(() => fileInputRef.current?.click(), []);
  const triggerCamera = useCallback(() => cameraInputRef.current?.click(), []);
  const triggerVideo  = useCallback(() => videoInputRef.current?.click(), []);

const handlePickFile = useCallback(async (f: File | null | undefined) => {
  if (!f) return;
  // NEW: reset gating so paywall never shows before results
  setLocked(false); setShowPaywall(false);

  setErrorMsg(null);
  const raw = await readAsDataURL(f);
  const down = await downscaleToJpeg(raw, 1700, 1700, 0.88);
  setImgDataUrl(down);
  setAnalysis(null);
  setDifferential(null);

  // NEW: forget previous input key
  setLastInputKey(null);
  setLastTier(null);
}, []);


  // Video flow
  const handlePickVideo = useCallback(async (f: File | null | undefined) => {
    if (!f) return;

    // NEW: reset gating at run start
    setLocked(false); setShowPaywall(false);

    setErrorMsg(null);
    setAnalysis(null);
    setDifferential(null);

// pre-check credits (we lock for everyone except unlimited passes)
let shouldLockVideo = true;
try {
  const s0 = await fetch(`/api/credits/status?user_id=${userId}`, {
    cache: "no-store",
  }).then((r) => r.json());

  const creditsNum = Number(s0?.credits ?? 0);
  const hasPass = !!s0?.pass_unlimited;

  setCredits(creditsNum);
  setPassUnlimited(hasPass);

  // Same rule as photo
  shouldLockVideo = !hasPass;
} catch {
  shouldLockVideo = true;
}



    if (!vehicle.make || !vehicle.model || !vehicle.year) {
      setErrorMsg("Select Make / Model / Year first.");
      return;
    }

    try {
      track("analyze_run_video", { make: vehicle.make, model: vehicle.model, year: vehicle.year });
      setBusy(true);
      const { frames, audioBase64 } = await extractFramesAndAudioFromVideo(f, { maxFrames: 6, scaleW: 960, quality: 5 });
      if (!frames.length) throw new Error("We couldn’t read that video. Try a short walk-around in good lighting.");

      const mid = frames[Math.floor(frames.length / 2)];
      setImgDataUrl(mid);

      // NEW: build key for this video input (mid frame + vehicle + city)
      const inputKey = makeInputKey("video", mid);

      // If we already have an analysis for this exact video input,
      // do not call the backend again; just reuse the current result.
      if (analysis && lastInputKey === inputKey && lastTier === "video") {
        return;
      }
      setLastInputKey(inputKey);
      setLastTier("video");

      const body = {
        frames, audioBase64, city: city || null,
        make: vehicle.make, model: vehicle.model, year: vehicle.year, vin: vehicle.vin || null,
        locale: (typeof window !== "undefined" && localStorage.getItem("ae_lang")) || "en",
      };

      const r = await fetch("/api/analyze-video-lite", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });

      const text = await r.text();
      const d = safeJson<any>(text);

      if (!d?.ok) {
        setErrorMsg(d?.analysisError || "Video analysis failed. Try again with a slower, steady walk-around.");
        track("analyze_error", { where: "video", msg: d?.analysisError || "unknown" });
        return;
      }

      if (d.previewFrameDataUrl) setImgDataUrl(d.previewFrameDataUrl);
      const nextVideo = d.analysis as Analysis;

      // Pose results
      setAnalysis(nextVideo);
      setLastInputKey(inputKey);
      setLastTier("video");


      // keep full analysis so it can appear unlocked right after payment
        saveLast(
        {
          analysis: nextVideo,
          imgDataUrl: d.previewFrameDataUrl || mid,
          vehicle,
          city,
          displayCurrency: uiCurrency,
          differential: null, // will fill when we get it
        },
        shouldLockVideo
      );


      // request differential (range)
      fetchDifferential(nextVideo);

      // Lock AFTER results are set; overlay opens on paint
      if (shouldLockVideo) setLocked(true);

    } catch (e:any) {
      setErrorMsg(e?.message || "Video analysis error.");
      track("analyze_error", { where: "video", msg: String(e?.message || "unknown") });
    } finally {
      setBusy(false);
    }
  }, [vehicle, city, uiCurrency, userId]);

  const conservativeDrivable = (a: Analysis): boolean => {
    const parts = (a.lineItems || []).map(li => (li.part || "").toLowerCase());
    const hasRoof = parts.some(p => p.includes("roof"));
    const hasFront = parts.some(p => p.includes("front"));
    const hasWindshield = parts.some(p => p.includes("windshield"));
    const sevish = a.totals.estimatedTotal >= 1500 || (hasRoof && hasFront);
    return !(sevish || hasWindshield);
  };

  // Fetch differential scenarios from server (OpenAI) — and persist
  const fetchDifferential = useCallback(async (theAnalysis: Analysis) => {
    try {
      setDiffLoading(true);
      const r = await fetch("/api/differential", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          analysis: theAnalysis,
          currency: theAnalysis.pricing?.currency || theAnalysis.currency || "USD",
        }),
      });
      const d = await r.json().catch(() => null);
      if (!d?.ok || !Array.isArray(d?.scenarios)) {
        throw new Error(d?.error || "Differential analysis unavailable.");
      }

      const scenarios = d.scenarios as DifferentialScenario[];
      const band = (d.band || null) as DiffBand | null;
      const zero = (d.zeroPossible || null) as ZeroPossible | null;

      setDifferential(scenarios);
      setDiffBand(band);
      setZeroPossible(zero);

      // Persist diff into last payload so it survives Stripe redirect
      const last = loadLast() || {};
      const { __locked, ...rest } = last as any;
      saveLast(
        {
          ...rest,
          analysis: theAnalysis,
          differential: scenarios,
          diffBand: band,
          zeroPossible: zero,
        },
        __locked
      );


    } catch (e:any) {
      setDifferential([]); // explicit empty
      console.error("Differential error:", e?.message || e);
    } finally {
      setDiffLoading(false);
    }
  }, []);

    // Build a stable key from everything that affects the analysis result
  const makeInputKey = useCallback(
    (mode: "photo" | "video", midFrameDataUrl?: string | null) => {
      return JSON.stringify({
        mode,
        img: midFrameDataUrl ?? imgDataUrl,
        city,
        vehicle: {
          make: vehicle.make,
          model: vehicle.model,
          year: vehicle.year,
          vin: vehicle.vin,
        },
      });
    },
    [imgDataUrl, city, vehicle]
  );


  // PHOTO flow
  const runAnalyze = useCallback(async () => {
    // reset gating so paywall never appears before we have results
    setLocked(false); setShowPaywall(false);

    setErrorMsg(null);

    if (!imgDataUrl) { setErrorMsg("Add a clear photo of the damaged area."); return; }
    if (!vehicle.make || !vehicle.model || !vehicle.year) { setErrorMsg("Select Make / Model / Year."); return; }

    // NEW: build a key for this exact photo input
    const inputKey = makeInputKey("photo");

    // If we already have an analysis for this exact input,
    // do not call the API again; just reuse the current result.
    if (analysis && lastInputKey === inputKey && lastTier === "photo") {
      return;
    }

    // From here, we know we are doing a *new* analysis
    setAnalysis(null);
    setDifferential(null);
    setLastInputKey(inputKey);
    setLastTier("photo");

// pre-check credits (we lock for everyone except unlimited passes)
// SAFE DEFAULT: if anything goes wrong, we assume paywall is required.
let shouldLock = true;
try {
  const s0 = await fetch(`/api/credits/status?user_id=${userId}`, {
    cache: "no-store",
  }).then((r) => r.json());

  const creditsNum = Number(s0?.credits ?? 0);
  const hasPass = !!s0?.pass_unlimited;

  setCredits(creditsNum);
  setPassUnlimited(hasPass);

  // 🔑 New rule:
  // - Unlimited pass  -> no lock
  // - Credits or no credits -> still lock, user must "Unlock" (spends 1 credit or buys)
  shouldLock = !hasPass;
} catch {
  // keep shouldLock = true → locked by default
  shouldLock = true;
}



    try {
      track("analyze_run_photo", { make: vehicle.make, model: vehicle.model, year: vehicle.year });
      setBusy(true);
      const [, payloadBase64] = imgDataUrl.split("base64,");
      const body = {
        imageBase64: payloadBase64, mimeType: "image/jpeg",
        city: city || null, make: vehicle.make, model: vehicle.model, year: vehicle.year, vin: vehicle.vin || null,
        userNote: null, userContext: null,
        locale: (typeof window !== "undefined" && localStorage.getItem("ae_lang")) || "en",
      };
      const r = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body)
      });
      const text = await r.text();
      const d = safeJson<any>(text);
      if (!d?.ok) {
        setErrorMsg(d?.analysisError || "We couldn’t read that photo. Try a clearer shot, straight on, in good light.");
        track("analyze_error", { where: "photo", msg: d?.analysisError || "unknown" });
        return;
      }

      let next: Analysis = d.analysis as Analysis;

      try {
        const pr = await fetch("/api/prognosis", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ analysis: next, imageDataUrl: imgDataUrl })
        }).then((x) => x.json());
        if (pr?.ok && pr.prognosis) { next = { ...next, prognosis: pr.prognosis, drivable: pr.prognosis?.drivable }; }
        else { next = { ...next, drivable: conservativeDrivable(next) }; }
      } catch {
        next = { ...next, drivable: conservativeDrivable(next) };
      }

      setAnalysis(next);
      setLastInputKey(inputKey);
      setLastTier("photo");

      // keep full analysis (diff will be filled after fetchDifferential resolves)
      saveLast(
        {
          analysis: next,
          imgDataUrl,
          vehicle,
          city,
          displayCurrency: uiCurrency,
          differential: null,
        },
        shouldLock  // <= important : locked = true pour ce nouveau scan (sauf pass illimité)
      );


      // Immediately request differential
      fetchDifferential(next);

      // Lock AFTER results are set; modal opens after first paint
      if (shouldLock) setLocked(true);

    } catch (e: any) {
      setErrorMsg(e?.message || "Unknown error.");
      track("analyze_error", { where: "photo", msg: String(e?.message || "unknown") });
    } finally {
      setBusy(false);
    }
  }, [imgDataUrl, vehicle, city, uiCurrency, fetchDifferential, userId]);

  // If we restored analysis but don't have differential yet, refetch it automatically
  useEffect(() => {
    if (analysis && (!differential || !differential.length) && !diffLoading) {
      fetchDifferential(analysis);
    }
  }, [analysis?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const unlockNow = useCallback(async () => {
    try {
       if (passUnlimited) {
      setLocked(false);
      setShowPaywall(false);
      fireConfetti();

      // PATCH 4b — persister le déverrouillage pour les passes illimités
      const last = loadLast();
      if (last?.analysis) {
        const { __locked, ...rest } = last as any;
        saveLast(rest, false);
      }

      return;
    }

      const resp = await fetch("/api/credits/use", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId })
      }).then(r=>r.json());

      if (!resp?.ok) throw new Error(resp?.error || "Could not use a credit");

          setCredits(c => Math.max(0, c - 1));
      setLocked(false);
      setShowPaywall(false);
      fireConfetti();

      // mettre à jour le lock dans sessionStorage
      const last = loadLast();
      if (last?.analysis) {
        const { __locked, ...rest } = last as any;
        saveLast(rest, false);
      }

    } catch (e:any) {
      alert(e?.message || "Unlock error");
    }
  }, [userId, passUnlimited]);





  const top2Parts = analysis?.lineItems?.slice().sort((a,b)=>(b.lineTotal ?? 0)-(a.lineTotal ?? 0)).slice(0,2).map(x=>x.part).filter(Boolean) || [];

  const drivableTip =
    (analysis as any)?.prognosis?.rationale ||
    ((analysis as any)?.prognosis?.riskByHorizon
      ? [
          (analysis as any).prognosis.riskByHorizon.h24 && `24h: ${(analysis as any).prognosis.riskByHorizon.h24}`,
          (analysis as any).prognosis.riskByHorizon.d7 && `7d: ${(analysis as any).prognosis.riskByHorizon.d7}`,
          (analysis as any).prognosis.riskByHorizon.d30 && `30d: ${(analysis as any).prognosis.riskByHorizon.d30}`,
        ].filter(Boolean).join(" • ")
      : "");

  const drivableLabel = analysis?.drivable === false ? "No" : analysis?.drivable === true ? "Yes" : "—";
  const drivableClass = analysis?.drivable === false ? "bad" : analysis?.drivable === true ? "good" : "neutral";

  const rawGrowth = useMemo(
    () => extractGrowth((analysis as any)?.prognosis) ?? { h24:0, d7:0, d30:0, m3:0, m6:0, y1:0 },
    [analysis?.id, (analysis as any)?.prognosis]
  );
  const toPct = (n?: number) => (typeof n === "number" && isFinite(n)) ? Math.round(n * 100) : null;
  const costChips = useMemo(() => ({
    h24: toPct(rawGrowth.h24), d7: toPct(rawGrowth.d7), d30: toPct(rawGrowth.d30),
    m3: toPct(rawGrowth.m3),  m6: toPct(rawGrowth.m6),  y1: toPct(rawGrowth.y1),
  }), [rawGrowth]);
  const hasAnyGrowth = useMemo(() =>
    [costChips.h24, costChips.d7, costChips.d30, costChips.m3, costChips.m6, costChips.y1].some(v => (v ?? 0) > 0),
    [costChips]
  );

  const hasGlass = useMemo(() => (analysis?.lineItems || []).some(li => /windshield|glass/i.test(li.part || "")), [analysis?.id]);
  const legalHint = useMemo(() => hasGlass ? jurisdictionHint(city) : null, [city, hasGlass]);

  const laymanExplainers = useMemo(
    () => (analysis ? buildLaymanExplainers(analysis, (n)=>fmtUI(n)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [analysis?.id, uiCurrency]
  );

  const urgency = useMemo(() => deriveUrgency(analysis), [analysis?.id, (analysis as any)?.prognosis, analysis?.drivable]);

  // Price range for the hero.
  // 👉 Always center the range on analysis.totals.estimatedTotal
  // so the big blue numbers stay coherent with the line-items total.
  const uiRange = useMemo(() => {
    if (!analysis) return null;

    const est = analysis.totals?.estimatedTotal ?? analysis.totals?.subtotal ?? 0;
    if (!est || !isFinite(est)) return null;

    let lowUSD = est * 0.8;
    let highUSD = est * 1.25;

    // If we have a band from /api/differential, use it ONLY to decide
    // how wide the range is – we keep the center at `est`.
    if (diffBand) {
      const bandMid =
        diffBand.p50USD ||
        (diffBand.p10USD && diffBand.p90USD
          ? (diffBand.p10USD + diffBand.p90USD) / 2
          : est);

      const bandWidth =
        diffBand.p90USD && diffBand.p10USD
          ? diffBand.p90USD - diffBand.p10USD
          : est * 0.4;

      const scale = bandMid > 0 ? est / bandMid : 1;
      const half = (bandWidth / 2) * scale;

      lowUSD = est - half;
      highUSD = est + half;
    } else if (differential && differential.length) {
      // If no explicit band but we have scenarios, take their spread as width,
      // still centered on `est`.
      const realistic = differential.filter((s) => {
        const tinyZero = s.lowUSD === 0 && s.highUSD <= 50;
        const isBenign = /benign|sensor/i.test(s.title || "");
        return !(tinyZero || isBenign);
      });
      const base = realistic.length ? realistic : differential;
      const min = Math.min(...base.map((s) => s.lowUSD));
      const max = Math.max(...base.map((s) => s.highUSD));
      const width = Math.max(0, max - min) || est * 0.4;
      const half = width / 2;
      lowUSD = est - half;
      highUSD = est + half;
    }

    // Guardrails: never show a range that is way lower than the own estimate
    // (this is the bug you saw).
    if (lowUSD < est * 0.4) lowUSD = est * 0.4;
    if (highUSD < est * 1.05) highUSD = est * 1.05;

    return {
      low: convert(lowUSD, analysisCurrency, uiCurrency),
      high: convert(highUSD, analysisCurrency, uiCurrency),
    };
  }, [analysis?.id, diffBand, differential, analysisCurrency, uiCurrency]);

    const openReport = useCallback(async () => {
    if (!analysis) return;
    try {
      setBusy(true);

      // Single source of truth for the range: reuse the hero's range,
      // converted back to the analysis base currency.
      let rangeOverride: { lowBase: number; highBase: number } | undefined;
      if (uiRange) {
        const baseCurrency: CurrencyCode =
          (analysis?.pricing?.currency || analysis?.currency || "USD") as CurrencyCode;
        rangeOverride = {
          lowBase: convert(uiRange.low, uiCurrency, baseCurrency),
          highBase: convert(uiRange.high, uiCurrency, baseCurrency),
        };
      }

      const r = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/html" },
        body: JSON.stringify({
          analysis,
          displayCurrency: uiCurrency,
          differential,
          diffBand,
          zeroPossible,
          rangeOverride,
        }),
      });
      const html = await r.text();
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `AeroEstimate-${analysis.id}.html`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setErrorMsg("Could not generate report.");
    } finally {
      setBusy(false);
    }
  }, [analysis, uiCurrency, differential, diffBand, zeroPossible, uiRange]);

  const uiLabor = analysis ? fmtUI(analysis.totals.laborUSD) : "—";
  const uiParts = analysis ? fmtUI(analysis.totals.partsUSD) : "—";
  const uiPaint = analysis ? fmtUI(analysis.totals.paintUSD) : "—";

  return (
    <main className="container pb-safe">
      <div className="brandRow">
        <div className="logo" />
        <div>
          <h1 className="title gradient">AeroEstimate</h1>
          <div className="subhead">One photo → clear estimate. That’s it.</div>
        </div>

        <div className="brandRight">
          <div className="creditBadge">
            {passUnlimited ? (
              <span className="pill pass">∞ Unlimited pass</span>
            ) : (
              <span className="pill">
                Credits: <b>{credits}</b>
              </span>
            )}
          </div>
          <div style={{ minWidth: 160 }}>
            <label htmlFor="curSel">Display currency</label>
            <select
              id="curSel"
              className="input small"
              value={displayCurrency}
              onChange={(e) => setDisplayCurrency(e.target.value as CurrencyCode)}
            >
              <option value="USD">USD</option>
              <option value="CAD">CAD</option>
            </select>
          </div>
        </div>
      </div>


      {/* Photo & Vehicle */}
      <section className="card cardGlow">
        <h3 className="cardTitle">Photo &amp; vehicle</h3>

        <div className="twoCol" style={{ alignItems: "start" }}>
          {/* Left: photo or video */}
          <div className="stack gap12">

         <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 10 }}>
  {!proVideoEnabled ? (
    <>
      <button className="btn small" onClick={triggerFile}>Upload photo</button>
      <button className="btn small" onClick={triggerCamera}>Take photo</button>
    </>
  ) : (
    <>
      <button className="btn small" onClick={triggerVideo}>Take video (Pro)</button>
      <button className="btn small" onClick={triggerVideoUpload}>Upload video</button>
    </>
  )}
</div>

{proVideoEnabled && (
  <details className="tips">
    <summary>Video tips</summary>
    <ul>
      <li>Walk slowly around the whole car</li>
      <li>Keep 1–2 meters distance</li>
      <li>Pause 2–3 seconds on damaged areas</li>
      <li>Avoid filming into the sun</li>
    </ul>
  </details>
)}


            <input ref={fileInputRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => handlePickFile(e.currentTarget.files?.[0])} />
            <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => handlePickFile(e.currentTarget.files?.[0])} />
           {proVideoEnabled && (
  <>
    <input ref={videoInputRef} type="file" accept="video/*" capture="environment" style={{ display: "none" }} onChange={(e) => handlePickVideo(e.currentTarget.files?.[0])} />
    <input ref={videoUploadInputRef} type="file" accept="video/*" style={{ display: "none" }} onChange={(e) => handlePickVideo(e.currentTarget.files?.[0])} />
  </>
)}


            {imgDataUrl && (
              <div className="imgWrap">
                <img className={`ae-preview ${analysis ? "afterResult" : ""}`} src={imgDataUrl} alt="Vehicle" />
              </div>
            )}

            <div className="grid">
              <button
                className="btn small ghost"
                onClick={() => { setImgDataUrl(null); setAnalysis(null); setDifferential(null); setErrorMsg(null); saveLast(null); }}
              >
                Reset photo
              </button>
            </div>
          </div>

          {/* Right: vehicle fields */}
          <div className="stack gap12">
            <VehiclePicker value={vehicle} onChange={setVehicle} imgBase64={imgDataUrl} />

            <div className="grid grid2">
              <div>
                <label>City (optional)</label>
                <input className="input" placeholder="e.g. Montreal" value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div>
                <label>Display currency</label>
                <input className="input" value={displayCurrency} disabled />
              </div>
            </div>

                        <div>
              <label>Email for your report (optional)</label>
              <input
                className="input"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={handleEmailSave}
              />
              <p className="subtle" style={{ fontSize: 11, marginTop: 4 }}>
                We use this to attach credits and reports to you.
              </p>
            </div>


            <div className="grid grid2">
              <button className="btn" onClick={runAnalyze} disabled={!imgDataUrl || busy}>
  {busy ? "Analyzing…" : "Run analysis"}
</button>

              <button className="btn ghost" onClick={() => { setAnalysis(null); setDifferential(null); setErrorMsg(null); saveLast(null); }} disabled={busy}>
                Clear results
              </button>
            </div>

            {errorMsg && <div className="error" role="alert">{errorMsg}</div>}
          </div>
        </div>
      </section>

      {/* Loading skeleton */}
      {busy && !analysis && (
        <section className="card cardGlow">
          <h3 className="cardTitle">Estimate</h3>
          <div className="stack gap12">
            <div className="priceHero">
              <div className="bigTotal"><Skeleton h={40} w={220} /></div>
              <div className="subtle" style={{ marginTop: 6 }}><Skeleton h={14} w={220} /></div>
            </div>
            <div className="whyBox">
              {Array.from({ length: 2 }).map((_, i) => (
                <div className="whyItem" key={i}>
                  <div>
                    <div className="whyTitle"><Skeleton h={16} w={220} /></div>
                    <div className="whyMeta" style={{ marginTop: 6 }}><Skeleton h={12} w={200} /></div>
                    <div className="whyBecause"><Skeleton h={14} w={260} /></div>
                  </div>
                  <div className="whyPrice"><Skeleton h={16} w={80} /></div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <div className={locked ? "ae-locked" : ""}>
  {analysis && (
<section ref={resultRef} className="card cardGlow resultCard">
          <h3 className="cardTitle">Estimate</h3>

          {/* Hero */}
          <div className="priceHero ae-hero" aria-live="polite">
            <div className="ae-hero-line">
              <div className="bigTotal" title={uiRange ? "" : "Waiting for differential analysis"}>
  {uiRange ? (
    <div className="ae-range">
      <span className="ae-amt">
        <CountUp value={uiRange.low} formatter={(n) => fmt(n, uiCurrency)} />
      </span>
      <span className="ae-sep">–</span>
      <span className="ae-amt">
        <CountUp value={uiRange.high} formatter={(n) => fmt(n, uiCurrency)} />
      </span>

<span className="ae-why">
  <button
    className="infoDot"
    aria-label="Why a range?"
    onClick={() => setHelpOpen("range")}
  >
    ?
  </button>
</span>


    </div>
  ) : diffLoading ? <Skeleton h={32} w={160} /> : <span>—</span>}
</div>


<div className="ae-hero-right">
  <button
    type="button"
    className={`pill ${drivableClass}`}
    onClick={() => drivableTip && setHelpOpen("risk")}
    aria-label={`Drivable: ${drivableLabel}${drivableTip ? `. ${drivableTip}` : ""}`}
  >
    Drivable: {drivableLabel}
  </button>




                <span className={`ae-badge urgency ${urgency.level}`} title={urgency.note || ""}>
                  Urgency&nbsp;<b>{urgency.label}</b>
                </span>
              </div>
            </div>

           <div className="subtle ae-meta">
  Parts + labor • {uiCurrency}
  {hydrated && city ? ` • ${city}` : ""}
  {" • "}
  <a href="/methodology" className="u">
    How we calculate this
  </a>
</div>


            <div className="ae-stats">
              <div className="ae-stat"><small>Labor</small><b>{uiLabor}</b></div>
              <div className="ae-stat"><small>Parts</small><b>{uiParts}</b></div>
              <div className="ae-stat"><small>Paint</small><b>{uiPaint}</b></div>
            </div>

            {hasAnyGrowth && (
              <div className="ae-chiprow">
                <AnimatedPercent valuePct={costChips.h24} label="24h" />
                <AnimatedPercent valuePct={costChips.d7}  label="7d" />
                <AnimatedPercent valuePct={costChips.d30} label="30d" />
                <AnimatedPercent valuePct={costChips.m3}  label="3m" />
                <AnimatedPercent valuePct={costChips.m6}  label="6m" />
                <AnimatedPercent valuePct={costChips.y1}  label="1y" />
              </div>
            )}

            {legalHint ? <div className="subtle" style={{ marginTop: 6 }}>{legalHint}</div> : null}

            {analysis.drivable === false && (
              <div className="ae-alert ae-alert--danger" role="alert">
                ⚠️ Do not drive. {(analysis as any)?.prognosis?.recommendedAction
                  ? String((analysis as any).prognosis.recommendedAction)
                  : "Arrange a tow or mobile service."}
              </div>
            )}
      {uiRange && (
  <>
    <p className="subtle" style={{ marginTop: 8 }}>
      Budget guidance: plan for roughly{" "}
      <b>{fmt(uiRange.low, uiCurrency)}–{fmt(uiRange.high, uiCurrency)}</b>{" "}
      at most repair shops.
      {zeroPossible && (
        <>
          {" "}
          There’s also a small chance it’s mostly cosmetic or sensor-only (
          {fmt(convert(zeroPossible.lowUSD, analysisCurrency, uiCurrency), uiCurrency)}–
          {fmt(convert(zeroPossible.highUSD, analysisCurrency, uiCurrency), uiCurrency)}),
          but treat that as an exception.
        </>
      )}
    </p>

    <p className="subtle" style={{ marginTop: 4 }}>
      AeroEstimate uses a hybrid model: AI only interprets the damage
      (which parts, repair vs replace, severity). The dollar amounts come
      from our own parts & labor tables by city, so the same vehicle and
      photo always produce the same estimate.
    </p>
  </>
)}


          </div>

            {helpOpen === "risk" && drivableTip && (
  <div className="sheet" role="dialog" aria-modal="true" onClick={() => setHelpOpen(null)}>
    <div className="sheetBox" onClick={(e) => e.stopPropagation()}>
      <h4 className="sheetTitle">Risk notes</h4>
      <p className="sheetText">{drivableTip}</p>
      <button className="btn small" onClick={() => setHelpOpen(null)}>Close</button>
    </div>
  </div>
)}

{helpOpen === "range" && (
  <div className="sheet" role="dialog" aria-modal="true" onClick={() => setHelpOpen(null)}>
    <div className="sheetBox" onClick={(e) => e.stopPropagation()}>
      <h4 className="sheetTitle">How the estimate range works</h4>
           <p className="sheetText">
        We show a range because from a single photo, a shop may choose to{" "}
        <b>repair</b> or <b>replace</b> parts, and sometimes hidden damage shows up
        only once panels are removed. The main range reflects the most realistic
        outcomes; we only show very cheap “sensor/benign” cases as a small tail when
        they are genuinely plausible.
      </p>
      <button
        className="btn small"
        onClick={() => { setHelpOpen(null); openReport(); }}
      >
        Download summary
      </button>
      <button className="btn ghost small" onClick={() => setHelpOpen(null)} style={{ marginTop: 6 }}>
        Close
      </button>
    </div>
  </div>
)}


          {/* Likely action */}
          <div style={{ marginTop: 12, fontWeight: 900, letterSpacing: ".2px" }}>Likely action</div>

          {/* Why this total */}
          <div className="whyBox" style={{ marginTop: 8 }}>
            {analysis.lineItems.map((li, idx) => {
              const laborCost = (analysis.laborRate || 0) * (li.laborHours || 0);
              const line = li.lineTotal ?? (laborCost + (li.partsCost || 0) + (li.paintUSD || 0));
              const conf = confidenceForLineItem(li, analysis.detections);
              const cause = tidyCause(li.why, li);
              const pretty = niceCostLine(li, analysis.laborRate, fmtUI);

              return (
                <div className="whyItem reveal" key={idx}>
                  <div>
                    <div className="whyTitle">
                      {decorateGlossary(li.part)} <span className="subtle">· {li.action}</span>
                    </div>
                    {cause && <div className="whyBecause">{cause}</div>}
                    <div className="whyMeta">{pretty}</div>
                    {li.partsExplain && (
                      <div
                        className="whyMeta"
                        style={{ fontSize: 11, opacity: 0.8, marginTop: 4 }}
                      >
                        {li.partsExplain}
                      </div>
                    )}
                  </div>

                  <div style={{ textAlign: "right" }}>
                    {typeof conf === "number" && (
                      <div className="subtle" style={{ fontSize: 12, marginBottom: 2 }}>
                        Confidence: {Math.round(conf * 100)}%
                      </div>
                    )}
                    <div className="whyPrice">{fmtUI(line)}</div>
                  </div>
                </div>
              );
            })}
          </div>


          {/* Friendly one-liner summary */}
          <p className="lead" style={{ marginTop: 12 }}>
            {analysis.drivable === false
              ? `Do not drive. ${top2Parts.length ? `Issues with ${top2Parts.join(" and ")}.` : ""} Arrange a tow or mobile service.`
              : top2Parts.length
                ? `Most of the cost is from ${top2Parts.join(" and ")}. ${urgency.label === "Can wait" ? "You can drive for now; book a repair." : urgency.label === "Fix soon" ? "Book a repair within ~1–2 weeks." : "Address immediately."}`
                : urgency.label === "Can wait"
                  ? "You can still drive for now. Book a repair soon."
                  : urgency.label === "Fix soon"
                    ? "Book a repair within ~1–2 weeks."
                    : "Address immediately."}
          </p>

          {/* CTA */}
          <div className="grid" style={{ gridTemplateColumns: "1fr", gap: 12 }}>
<button className="btn" onClick={openReport} disabled={diffLoading}>
              {diffLoading ? "Preparing summary…" : "Download summary"}
            </button>
          </div>
        </section>
        )}
        {/* 👉 AJOUTE ICI */}
{locked && analysis && !showPaywall && (
  <div className="unlockBar">
    Full line items and the downloadable report are locked.
    <button
      className="btn small"
      onClick={() => setShowPaywall(true)}
      style={{ marginLeft: 8 }}
    >
      Unlock this estimate • 1 credit
    </button>
  </div>
)}

</div>
      {busy ? <AutoSpinner label="Analyzing…" /> : null}


      <PaywallOverlay
        visible={showPaywall}
        onClose={() => setShowPaywall(false)}
        onUnlock={unlockNow}
        credits={credits}
        product={tier}
        userId={userId}
        startCheckout={startCheckout}
        onAuthSuccess={({ userId: newId, credits: newCredits, passUnlimited: newPass, email: newEmail }) => {
          if (newId && newId !== userId) {
            setUserId(newId);
          }
          setCredits(newCredits);
          if (typeof newPass === "boolean") {
            setPassUnlimited(newPass);
          }
          if (newEmail) {
            setEmail(newEmail);
          }
        }}
      />



      {/* Small local styles */}
      <style jsx>{`
        .tips { font-size: 12px; color: #cfe4ff; border: 1px solid #132234; background:#0d1621; border-radius:10px; padding:8px 10px; }
        .tips summary { cursor: pointer; font-weight: 800; margin-bottom: 6px; }
        .tips ul { margin: 0; padding-left: 18px; }

        /* Range / hero layout */
        .ae-hero-line{display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap}
        .bigTotal{font-variant-numeric:tabular-nums;white-space:normal;min-width:0;}
        .rangeTotal{display:flex;align-items:baseline;gap:4px}
        .rangeTotal .dash{opacity:.7}

        /* Info dot + tooltip */
        .infoDot{
          width:18px;height:18px;border-radius:999px;border:1px solid rgba(255,255,255,.25);
          background:transparent;color:#cfe4ff;font-weight:800;font-size:12px;line-height:16px
        }
        .tooltipBox .linkLike{
          background:none;border:none;color:#7cc2ff;padding:0;margin:0;cursor:pointer;font-weight:700
        }

        /* Right chips don’t get crushed */
        .ae-hero-right{display:flex;gap:8px;flex-wrap:wrap;margin-left:auto}

        /* Run analysis button: avoid squeeze on iPhone SE */
        .btn .btnLabel{white-space:nowrap}
        .btn .btnPrice{white-space:nowrap}
        @media (max-width:420px){
          .btn .btnPrice{display:block;font-size:12px;opacity:.9;margin-top:2px}
        }

        /* Urgency tints if global CSS doesn’t cover it */
        .urgency.can_wait { background: rgba(38, 186, 129, .18); border: 1px solid rgba(38,186,129,.35); }
        .urgency.soon     { background: rgba(255, 186, 36, .14); border: 1px solid rgba(255,186,36,.35); }
        .urgency.asap     { background: rgba(255, 77, 77, .16);  border: 1px solid rgba(255,77,77,.35); }

/* ===== Mobile-safe range & hero layout ===== */
.ae-hero .ae-hero-line{
  display:flex;
  align-items:flex-start;
  gap:12px;
  min-width:0;
}

/* Let the price line take space but not overflow */
.ae-hero .bigTotal{
  flex:1 1 100%;
  max-width:100%;
  min-width:0;
  font-size:0; /* children define their own size */
}

/* Range container: can wrap to 2 lines if needed */
.ae-hero .ae-range{
  display:flex;
  align-items:baseline;
  gap:8px;
  flex-wrap:wrap;     /* key for iPhone SE */
  max-width:100%;
  min-width:0;
}

.ae-hero .ae-amt{
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  font-weight: 900;
  line-height: 1.1;
  /* Slightly smaller for better mobile fit */
  font-size: clamp(18px, 7.2vw, 34px);
}

.ae-hero .ae-sep{
  line-height: 1.1;
  opacity: .9;
  font-weight: 800;
  font-size: clamp(16px, 6.6vw, 30px);
}


/* Keep the little "?" with the line, but don’t force overflow */
.ae-hero .ae-why{
  flex:0 0 auto;
}

/* Pills on the right go below price on very narrow screens */
@media (max-width:420px){
  .ae-hero .ae-hero-line{ flex-wrap:wrap; }
  .ae-hero .ae-hero-right{
    order:2;
    margin-left:0;
    flex-basis:100%;
  }
}

/* Fullscreen sheet for mobile readability */
.sheet{
  position:fixed; inset:0; z-index:5000;
  background:rgba(0,0,0,.55);
  display:grid; place-items:center; padding:16px;
}
.sheetBox{
  width:min(560px, 92vw); max-height:80vh; overflow:auto;
  background:#0c131b; border:1px solid #233349; border-radius:14px;
  padding:14px; box-shadow:0 14px 40px rgba(0,0,0,.45);
}
.sheetTitle{ margin:0 0 8px; font-size:16px; font-weight:900; letter-spacing:.2px; }
.sheetText{ color:#cfe4ff; font-size:14px; line-height:1.45; white-space:pre-wrap; }

/* Lock: floute la carte résultat tant que non déverrouillée */
.ae-locked .resultCard{
  filter: blur(8px);
  pointer-events: none;
  user-select: none;
  position: relative;
}
.ae-locked .resultCard::after{
  content: "Locked preview — unlock to reveal all details";
  position: absolute;
  inset: auto 12px 12px 12px;
  background: rgba(11,21,32,.9);
  border: 1px solid #2a5a88;
  border-radius: 12px;
  padding: 10px 12px;
  color: #bfe3ff;
  text-align: center;
}

/* Barre sticky d'upgrade quand le paywall est fermé */
.unlockBar{
  position: sticky;
  bottom: 16px;
  z-index: 2000;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  background: #0c131b;
  border: 1px solid #233349;
  border-radius: 12px;
  padding: 10px 12px;
  margin-top: 12px;
}
        .brandRight{
          margin-left:auto;
          display:flex;
          align-items:flex-end;
          gap:12px;
          flex-wrap:wrap;
          justify-content:flex-end;
        }

        .creditBadge .pill{
          display:inline-flex;
          align-items:center;
          gap:6px;
          border-radius:999px;
          border:1px solid #233349;
          padding:4px 10px;
          font-size:12px;
          background:#0d1621;
          color:#d5e7ff;
          white-space:nowrap;
        }

        .creditBadge .pill.pass{
          border-color:#2fd48f;
          background:rgba(47,212,143,.12);
          color:#b6ffe0;
        }

      `}</style>
    </main>
  );
}

/** Safe JSON parser */
function safeJson<T = any>(text: string | null | undefined): T | null {
  if (!text) return null as any;
  try { return JSON.parse(text) as T; } catch { return null as any; }
}
