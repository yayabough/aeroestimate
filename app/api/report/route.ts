export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Currency + helpers */
type Currency = "USD" | "CAD";

/** Shapes (subset) */
type Analysis = {
  id: string;
  city?: string | null;
  vehicle?: { make?: string; model?: string; year?: number; vin?: string | null };
  summary?: string;
  laborRate?: number;
  totals?: {
    subtotal?: number;
    estimatedTotal?: number;
    contingency?: number;
    laborUSD?: number;
    partsUSD?: number;
    paintUSD?: number;
  };
  lineItems?: Array<{
    part?: string;
    action?: string;
    severity?: string;
    laborHours?: number;
    partsCost?: number;
    lineTotal?: number;
    why?: string;
  }>;
  pricing?: { currency?: string };
  currency?: string;
  prognosis?: {
    severityScore?: number; // 0..1
    drivable?: boolean;
    recommendedAction?: string;
    riskByHorizon?: { h24?: string; d7?: string; d30?: string };
  };
};

type DifferentialScenario = {
  id: string;
  title: string;
  probability: number;    // 0..1
  lowUSD: number;
  highUSD: number;
  parts?: string[];
  laborHours?: number;
  notes?: string;
};

type DiffBand = {
  minUSD: number;
  p10USD: number;
  p50USD: number;
  p90USD: number;
  maxUSD: number;
};

type ZeroPossible = {
  lowUSD: number;
  highUSD: number;
  reason: string;
};

type Body = {
  analysis: Analysis;
  diy?: any;
  displayCurrency?: Currency;
  differential?: DifferentialScenario[];
  diffBand?: DiffBand | null;
  zeroPossible?: ZeroPossible | null;
  rangeOverride?: { lowBase: number; highBase: number } | null;
};


/* ─────────── helpers ─────────── */
function esc(s: string) {
  return String(s ?? "").replace(/[<&>"]/g, (c) => ({ "<": "&lt;", "&": "&amp;", ">": "&gt;", '"': "&quot;" } as any)[c]);
}
function asText(x: any): string {
  if (typeof x === "string") return x;
  if (!x || typeof x !== "object") return String(x ?? "");
  const name = x.name || x.label || x.part || x.tool || x.title || "";
  const qty = x.qty ?? x.quantity;
  const unit = x.unit ? ` ${x.unit}` : "";
  return name ? (qty ? `${name} × ${qty}${unit}` : name) : JSON.stringify(x);
}
const num = (v: any, f = 0) => (Number.isFinite(Number(v)) ? Number(v) : f);

const FX_USD_CAD = 1.35;
function convert(amount: number, from: Currency, to: Currency): number {
  const n = num(amount, 0);
  if (from === to) return n;
  return from === "USD" && to === "CAD" ? n * FX_USD_CAD : n / FX_USD_CAD;
}
// narrow currency symbol for layout stability
function fmt(n: number, cur: Currency) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: cur,
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: 2,
  }).format(n);
}

/* ─────────── route ─────────── */
export async function POST(req: Request) {
  let body: Body = { analysis: undefined as any };
  try { body = (await req.json().catch(() => ({}))) as Body; } catch {}
  const { analysis, diy, displayCurrency, differential, diffBand, zeroPossible, rangeOverride } = body || {};

  if (!analysis) return new Response("analysis required", { status: 400 });

  // Base currency from the analysis; UI currency from the client (fallback to base)
  const baseCurrency = ((analysis?.pricing?.currency || analysis?.currency || "USD") as Currency);
  const uiCurrency: Currency = displayCurrency === "USD" || displayCurrency === "CAD" ? displayCurrency : baseCurrency;
  const toUi = (n: number) => convert(n, baseCurrency, uiCurrency);

  /* Line items table */
  const rows =
    Array.isArray(analysis?.lineItems) && analysis.lineItems.length
      ? analysis.lineItems
          .map((li) => {
            const moHours = num(li?.laborHours, 0);
            const laborRateBase = num(analysis?.laborRate, 0);
            const laborCostBase = laborRateBase * moHours;
            const partsBase = num(li?.partsCost, 0);
            const lineBase = num(li?.lineTotal, laborCostBase + partsBase);

            const laborCost = toUi(laborCostBase);
            const parts = toUi(partsBase);
            const line = toUi(lineBase);

            return `
      <tr>
        <td>
          <b>${esc(li?.part || "")}</b>
          ${li?.why ? `<div class="tiny muted">${esc(li.why)}</div>` : ""}
          ${(li as any)?.partsExplain ? `<div class="tiny muted">${esc((li as any).partsExplain)}</div>` : ""}
        </td>
        <td>${esc(li?.action || "")}</td>
        <td>${esc(li?.severity || "—")}</td>
        <td>${moHours.toFixed(2)}</td>
        <td>${esc(fmt(laborCost, uiCurrency))}</td>
        <td>${esc(fmt(parts, uiCurrency))}</td>
        <td>${esc(fmt(line, uiCurrency))}</td>
      </tr>`;

          })
          .join("")
      : `<tr><td colspan="7" class="muted">No line items</td></tr>`;

  /* Prognosis block */
  const prog = analysis?.prognosis || {};
  const sev = Math.max(0, Math.min(1, Number(prog?.severityScore ?? 0)));
  const sevPct = Math.round(sev * 100);

  // Prefer the root analysis.drivable as single source of truth
  const drv =
    typeof (analysis as any)?.drivable === "boolean"
      ? (analysis as any).drivable
      : prog?.drivable;

  const drivable = drv === false ? "No" : drv === true ? "Yes" : "—";

  const prognosisHtml = `
    <div class="grid3">
      <div class="tile">
        <small class="muted">Severity</small>
        <div class="big">${sevPct}%</div>
        <div class="bar"><div class="barFill" style="width:${sevPct}%"></div></div>
      </div>
      <div class="tile">
        <small class="muted">Drivable</small>
        <div class="big">${esc(drivable)}</div>
      </div>
      <div class="tile">
        <small class="muted">Recommended action</small>
        <div class="big">${esc(String(prog?.recommendedAction || "—"))}</div>
      </div>
    </div>
    <div class="muted tiny">
      <b>Risk notes:</b>
      <ul>
        <li><b>24h:</b> ${esc(String(prog?.riskByHorizon?.h24 || "—"))}</li>
        <li><b>7d:</b> ${esc(String(prog?.riskByHorizon?.d7  || "—"))}</li>
        <li><b>30d:</b> ${esc(String(prog?.riskByHorizon?.d30 || "—"))}</li>
      </ul>
    </div>`.trim();

  // Totals (converted to UI currency)
  const estSubtotalBase = num(analysis?.totals?.subtotal, 0);
  const estTotalBase = num(analysis?.totals?.estimatedTotal, estSubtotalBase);
  const estContBase = num(analysis?.totals?.contingency, 0);
  const laborCostSumBase = num(analysis?.totals?.laborUSD, 0);
  const partsCostSumBase = num(analysis?.totals?.partsUSD, 0);
  const paintCostSumBase = num(analysis?.totals?.paintUSD, 0);

  const estSubtotal = toUi(estSubtotalBase);
  const estTotal = toUi(estTotalBase);
  const estCont = toUi(estContBase);
  const laborCostSum = toUi(laborCostSumBase);
  const partsCostSum = toUi(partsCostSumBase);
  const paintCostSum = toUi(paintCostSumBase);

  const laborRateBase = num(analysis?.laborRate, 0);
  const laborRateUi = toUi(laborRateBase);

  /* Differential (same data as UI) */
  const diffs = Array.isArray(differential) ? differential : [];
  const haveDiffs = diffs.length > 0;

  // Main range: if the client provides an override (computed with the hero logic),
  // use that as the single source of truth. Otherwise fall back to diffBand/scenarios.
  let overallLowUi = "—";
  let overallHighUi = "—";

  if (rangeOverride && typeof rangeOverride.lowBase === "number" && typeof rangeOverride.highBase === "number") {
    const lowBase = num(rangeOverride.lowBase, 0);
    const highBase = num(rangeOverride.highBase, 0);
    overallLowUi = fmt(toUi(lowBase), uiCurrency);
    overallHighUi = fmt(toUi(highBase), uiCurrency);
  } else if (diffBand) {
    const lowBase = num(diffBand.p10USD ?? diffBand.minUSD, 0);
    const highBase = num(diffBand.p90USD ?? diffBand.maxUSD, 0);
    overallLowUi = fmt(toUi(lowBase), uiCurrency);
    overallHighUi = fmt(toUi(highBase), uiCurrency);
  } else if (haveDiffs) {
    const realistic = diffs.filter((s) => {
      const tinyZero = s.lowUSD === 0 && s.highUSD <= 50;
      const isBenign = /benign|sensor/i.test(s.title || "");
      return !(tinyZero || isBenign);
    });

    const base = realistic.length ? realistic : diffs;
    const lowBase = Math.min(...base.map((s) => num(s.lowUSD, 0)));
    const highBase = Math.max(...base.map((s) => num(s.highUSD, 0)));

    overallLowUi = fmt(toUi(lowBase), uiCurrency);
    overallHighUi = fmt(toUi(highBase), uiCurrency);
  }


  const diffTable = haveDiffs
    ? diffs
        .slice()
        .sort((a,b)=> (b.probability ?? 0) - (a.probability ?? 0))
        .map((s) => {
          const pr = Math.round((s.probability ?? 0) * 100);
          const low = fmt(toUi(num(s.lowUSD, 0)), uiCurrency);
          const high = fmt(toUi(num(s.highUSD, 0)), uiCurrency);
          const parts = (s.parts || []).map(esc).join(", ");
          const notes = esc(String(s.notes || ""));
          return `
            <tr>
              <td>${esc(s.title || "—")}${parts ? `<div class="tiny muted">${parts}</div>` : ""}</td>
              <td>${pr}%</td>
              <td>${low} – ${high}</td>
              <td>${notes}</td>
            </tr>`;
        })
        .join("")
    : `<tr><td colspan="4" class="muted">No differential scenarios provided.</td></tr>`;

  const html = `<!doctype html><html><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>AeroEstimate — ${esc(analysis?.id || "")}</title>
  <style>
    :root{--fg:#111;--muted:#666;--edge:#e5e7eb;--bg:#fff;--chip:#f5f7fb;--accent:#0f6cf4;--warn:#a33}
    @media (prefers-color-scheme: dark){
      :root{--fg:#e6eef7;--muted:#9fb1c6;--edge:#1e2630;--bg:#0b0f14;--chip:#101722;--accent:#4da3ff;--warn:#ff8c8c}
    }
    html,body{margin:0;padding:0;background:var(--bg);color:var(--fg)}
    body{font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,Arial;padding:24px}
    h1,h2,h3{margin:0 0 8px}
    .muted{color:var(--muted)}
    .tiny{font-size:12px}
    .warn{color:var(--warn)}
    .grid3{display:grid;gap:10px;grid-template-columns:repeat(3,minmax(0,1fr));margin:8px 0}
    .grid2{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
    @media (max-width:760px){ .grid3,.grid2{grid-template-columns:1fr} }
    .tile{border:1px solid var(--edge);border-radius:10px;padding:10px;background:transparent}
    .big{font-size:18px;margin-top:4px}
    .row{display:grid;gap:6px}
    .samples{margin-top:6px;display:flex;flex-wrap:wrap;gap:6px}
    .chip{display:inline-block;padding:4px 8px;border-radius:999px;background:var(--chip);border:1px solid var(--edge);text-decoration:none;color:inherit}
    .bar{height:6px;background:var(--edge);border-radius:6px;overflow:hidden;margin-top:6px}
    .barFill{height:100%;background:linear-gradient(90deg,var(--accent),#27d6a8)}
    table{width:100%;border-collapse:collapse;margin:10px 0 2px}
    th,td{border-bottom:1px solid var(--edge);padding:6px 8px;text-align:left;vertical-align:top}
    th{color:var(--muted)}
    .space{height:12px}
    .footerNote{margin-top:10px}
    @media print{ .no-print{display:none !important} body{padding:8px} }
  </style></head><body>
  <h1>AeroEstimate</h1>
  <div class="muted">
    ${esc(String(analysis?.vehicle?.year || ""))} ${esc(String(analysis?.vehicle?.make || ""))} ${esc(String(analysis?.vehicle?.model || ""))}
    ${analysis?.vehicle?.vin ? ` · VIN ${esc(String(analysis?.vehicle?.vin))}` : ""} · ID ${esc(String(analysis?.id || ""))}
  </div>

  ${analysis?.summary ? `<p>${esc(String(analysis.summary))}</p>` : ""}

  <div class="grid3">
    <div class="tile">
      <small class="muted">Labor rate ${analysis?.city ? `· ${esc(String(analysis.city))}` : ""}</small>
      <div class="big">${esc(fmt(toUi(num(analysis?.laborRate,0)), uiCurrency))}/h</div>
      <div class="tiny muted">
        Labor: ${esc(fmt(laborCostSum, uiCurrency))} · Parts: ${esc(fmt(partsCostSum, uiCurrency))} · Paint: ${esc(fmt(paintCostSum, uiCurrency))}
      </div>
    </div>
    <div class="tile">
      <small class="muted">Subtotal</small>
      <div class="big">${esc(fmt(estSubtotal, uiCurrency))}</div>
      <div class="tiny muted">Contingency (10%): ${esc(fmt(estCont, uiCurrency))}</div>
    </div>
    <div class="tile">
      <small class="muted">Estimated total</small>
      <div class="big"><b>${esc(fmt(estTotal, uiCurrency))}</b></div>
    </div>
  </div>

  <h2>Estimated range (differential causes)</h2>
  <div class="tile">
    <div class="big"><b>${overallLowUi} – ${overallHighUi}</b></div>
    <div class="tiny muted">
      Range spans the most realistic causes inferred from your photo (repair vs. replace, hidden damage, etc.).
      ${
        zeroPossible
          ? `<br /><span class="tiny">
               There is also a small chance of a mostly cosmetic/sensor outcome
               (${esc(fmt(toUi(num(zeroPossible.lowUSD, 0)), uiCurrency))} – 
                ${esc(fmt(toUi(num(zeroPossible.highUSD, 0)), uiCurrency))}): ${esc(zeroPossible.reason)}
             </span>`
          : ""
      }
    </div>
  </div>

  <table>
    <thead>
      <tr><th>Possible cause</th><th>Likelihood</th><th>Range</th><th>Notes</th></tr>
    </thead>
    <tbody>
      ${diffTable}
    </tbody>
  </table>

  ${analysis?.prognosis ? `<h2>Risk & timeline</h2>${prognosisHtml}` : ""}

  <h2>Line items</h2>
  <table>
    <thead>
      <tr>
        <th>Part</th><th>Action</th><th>Severity</th><th>Labor (h)</th><th>Labor</th><th>Parts</th><th>Line total</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>

  ${diy ? renderDIY(diy) : ""}

  <p class="tiny muted footerNote">Parts amounts are guidance. Differential scenarios and ranges are inferred from OpenAI analysis of your image and typical repair patterns.</p>
  <p class="tiny muted footerNote">Generated by AeroEstimate — ${new Date().toLocaleString()}</p>
  </body></html>`.trim();

  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

/* DIY renderer */
function renderDIY(diy: any) {
  const tools = Array.isArray(diy?.tools) && diy.tools.length ? diy.tools.map(asText).join(", ") : "—";
  const parts = Array.isArray(diy?.parts) && diy.parts.length ? diy.parts.map(asText).join(", ") : "—";

  const stepsHtml = Array.isArray(diy?.steps)
    ? diy.steps
        .map((s: any, i: number) => {
          if (typeof s === "string") return `<li>${esc(s)}</li>`;
          const n = esc(String(s?.step ?? i + 1));
          const txt = esc(String(s?.instruction || s?.text || s?.desc || asText(s)));
          const caut = s?.caution ? ` <em class="warn">— ${esc(s.caution)}</em>` : "";
          return `<li><b>${n}.</b> ${txt}${caut}</li>`;
        })
        .join("")
    : "";

  return `
  <div class="space"></div>
  <h2>DIY (optional)</h2>
  <div class="grid2">
    <div class="tile">
      <div class="tiny muted">Estimated time</div>
      <div class="big">${
        diy.timeHoursLow != null && diy.timeHoursHigh != null
          ? `${diy.timeHoursLow}-${diy.timeHoursHigh} h`
          : diy.timeHours ?? "—"
      }</div>
    </div>
    <div class="tile">
      <div class="tiny muted">Difficulty</div>
      <div class="big">${diy.difficulty ?? "—"}/5</div>
    </div>
  </div>
  <div class="tile">
    <div><b>Tools:</b> ${esc(tools)}</div>
    <div><b>Parts/consumables:</b> ${esc(parts)}</div>
  </div>
  ${Array.isArray(diy?.steps) && diy.steps.length ? `<h3>Steps</h3><ol>${stepsHtml}</ol>` : ""}
  ${Array.isArray(diy?.safety) && diy.safety.length ? `<p class="tiny muted"><b>Safety:</b> ${diy.safety.map(asText).join("; ")}</p>` : ""}`;
}
