"use client";

import { useRef, useState } from "react";

type LineItem = {
  part: string;
  severity: "minor" | "moderate" | "severe";
  laborHours: number;
  partsCost: number;
  paint?: boolean;
  notes?: string;
  laborCost: number;
  paintCost: number;
  lineTotal: number;
};

type Success = {
  ok: true;
  analysis: {
    summary: string;
    model: string;
    laborRate: number;
    lineItems: LineItem[];
    totals: { subtotal: number; contingency: number; estimatedTotal: number };
  };
  env?: { OPENAI_API_KEY_present?: boolean };
};
type Failure = { ok: false; analysisError: string; env?: { OPENAI_API_KEY_present?: boolean } };
type ApiResponse = Success | Failure;

export default function AnalyzePage() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resp, setResp] = useState<ApiResponse | null>(null);
  const [error, setError] = useState<string>("");

  async function onPick() {
    fileRef.current?.click();
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const b64 = await fileToBase64(f);
    setImg(b64);
    setResp(null);
    setError("");
  }

  async function onAnalyze() {
    if (!img) return;
    setBusy(true);
    setError("");
    setResp(null);

    const [, payloadBase64] = img.split("base64,");
    const mime = img.match(/^data:(.*?);base64,/)?.[1] ?? "image/jpeg";

    try {
      const r = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ imageBase64: payloadBase64, mimeType: mime }),
      });
      const data: ApiResponse = await r.json();
      setResp(data);

      // ✅ discriminated union works; no extra "in" check needed
      if (!data.ok) {
  const msg = ('analysisError' in data ? data.analysisError : 'Analysis failed');
  setError(msg);
}
  } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={styles.wrap}>
      <h1 style={styles.h1}>Analyze Damage</h1>
      <p style={styles.sub}>Upload or take a photo. Get a breakdown and estimated cost.</p>

      <div style={styles.card}>
        <div style={styles.row}>
          <button onClick={onPick} style={styles.btnPrimary}>Use Camera / Upload</button>
          {img && (
            <button onClick={() => { setImg(null); setResp(null); }} style={styles.btnGhost}>
              Clear
            </button>
          )}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={onFile}
          style={{ display: "none" }}
        />

        {img ? (
          <img src={img} alt="preview" style={styles.preview} />
        ) : (
          <div style={styles.dropHint}>No photo yet.</div>
        )}

        <button
          onClick={onAnalyze}
          disabled={!img || busy}
          style={{ ...styles.btnPrimary, opacity: !img || busy ? 0.6 : 1 }}
        >
          {busy ? "Analyzing…" : "Analyze"}
        </button>
      </div>

      {error && <div style={styles.error}>{error}</div>}

      {resp && resp.ok && (
        <section style={styles.resultCard}>
          <h2 style={styles.h2}>Result</h2>
          <p style={{ marginTop: 8 }}>{resp.analysis.summary}</p>

          <div style={{ marginTop: 16 }}>
            <strong>Labor rate:</strong> {usd(resp.analysis.laborRate)}/hr
          </div>

          <div style={{ marginTop: 12, overflowX: "auto" }}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th>Part</th>
                  <th>Severity</th>
                  <th>Labor (hrs)</th>
                  <th>Labor $</th>
                  <th>Parts $</th>
                  <th>Paint $</th>
                  <th>Line total</th>
                </tr>
              </thead>
              <tbody>
                {resp.analysis.lineItems.map((li, i) => (
                  <tr key={i}>
                    <td>{li.part}</td>
                    <td style={{ textTransform: "capitalize" }}>{li.severity}</td>
                    <td>{li.laborHours}</td>
                    <td>{usd(li.laborCost)}</td>
                    <td>{usd(li.partsCost)}</td>
                    <td>{usd(li.paintCost)}</td>
                    <td><strong>{usd(li.lineTotal)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={styles.totals}>
            <div>Subtotal: <strong>{usd(resp.analysis.totals.subtotal)}</strong></div>
            <div>Contingency (10%): <strong>{usd(resp.analysis.totals.contingency)}</strong></div>
            <div style={{ fontSize: 20 }}>
              Estimated Total: <strong>{usd(resp.analysis.totals.estimatedTotal)}</strong>
            </div>
          </div>

          <small style={{ color: "#777" }}>
            Model: {resp.analysis.model}. Estimates are rough; confirm with a shop.
          </small>
        </section>
      )}
    </main>
  );
}

function usd(n: number) {
  return n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}
function fileToBase64(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

const styles: Record<string, React.CSSProperties> = {
  wrap: { fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Inter, Arial", padding: 16, maxWidth: 840, margin: "0 auto" },
  h1: { fontSize: 28, fontWeight: 800, margin: "6px 0 4px" },
  sub: { color: "#666", marginBottom: 12 },
  card: { background: "#0f1115", color: "#eaeaea", border: "1px solid #1d2330", borderRadius: 14, padding: 14 },
  row: { display: "flex", gap: 8, flexWrap: "wrap" },
  btnPrimary: { background: "linear-gradient(180deg,#2f7cff,#1751ff)", color: "white", border: "1px solid #174ad6", borderRadius: 10, padding: "10px 14px", cursor: "pointer", fontWeight: 700 },
  btnGhost: { background: "transparent", color: "#cbd5e1", border: "1px solid #334155", borderRadius: 10, padding: "10px 14px", cursor: "pointer", fontWeight: 600 },
  preview: { width: "100%", borderRadius: 12, border: "1px solid #1f2937", marginTop: 10 },
  dropHint: { marginTop: 10, padding: 24, border: "1px dashed #334155", borderRadius: 12, color: "#94a3b8", textAlign: "center", background: "#0b0e13" },
  error: { marginTop: 12, padding: 12, borderRadius: 10, border: "1px solid #7f1d1d", background: "#2b1212", color: "#fecaca" },
  resultCard: { marginTop: 16, border: "1px solid #1d2330", borderRadius: 14, padding: 14, background: "#0f1115", color: "#eaeaea" },
  h2: { fontSize: 20, margin: 0 },
  table: { width: "100%", borderCollapse: "collapse", minWidth: 600 },
  totals: { display: "grid", gap: 6, margin: "14px 0", paddingTop: 8, borderTop: "1px solid #1f2937", alignContent: "start" },
};
