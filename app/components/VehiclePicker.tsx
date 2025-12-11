"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import AutoSpinner from "./AutoSpinner";

/* ---------------------------------- Types --------------------------------- */

type MMY = { make: string; model: string; year: number };

type Props = {
  value?: Partial<MMY> & { vin?: string };
  onChange: (v: Partial<MMY> & { vin?: string }) => void;
  compact?: boolean;
  /** Data URL (e.g. "data:image/jpeg;base64,...") or plain base64 or null */
  imgBase64?: string | null;
};

type GuessOption = {
  label: string;
  make?: string;
  model?: string;
  years?: string;               // e.g. "2018–2021"
  probability: number;          // 0..1
};

type GuessPayload = {
  options: GuessOption[];
  suggestion?: { make?: string; model?: string; year?: number };
  confidence?: number;          // 0..1
  needsFullVehicleShot?: boolean;
  feedback?: string;
};

type VehiclesModelsResp = { models: string[] };
type VehiclesYearsResp  = { years: number[] };
type VinResp = { ok: boolean; make?: string; model?: string; year?: number };

/* ------------------------------ UI constants ------------------------------ */

const POPULAR_MAKES = [
  "ACURA","AUDI","BMW","BUICK","CADILLAC","CHEVROLET","CHRYSLER","DODGE","FORD",
  "GMC","HONDA","HYUNDAI","INFINITI","JEEP","KIA","LEXUS","LINCOLN","MAZDA",
  "MERCEDES-BENZ","MINI","MITSUBISHI","NISSAN","RAM","SUBARU","TESLA",
  "TOYOTA","VOLKSWAGEN","VOLVO","PORSCHE","LAND ROVER","JAGUAR"
].sort((a, b) => a.localeCompare(b));

/* --------------------------------- Helpers -------------------------------- */

function safeJson<T extends object = any>(text: string | null | undefined): Partial<T> {
  if (!text) return {} as Partial<T>;
  try { return JSON.parse(text) as Partial<T>; } catch { return {} as Partial<T>; }
}

const normalizeVIN = (v: string) =>
  v.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/[IOQ]/g, ""); // VIN does not use I,O,Q

/* -------------------------------- Component -------------------------------- */

export default function VehiclePicker({ value, onChange, compact, imgBase64 }: Props) {
  const [makes] = useState<string[]>(POPULAR_MAKES);
  const [models, setModels] = useState<string[]>([]);
  const [years,  setYears]  = useState<number[]>([]);
  const [loading, setLoading] = useState(false);

  const [guesses, setGuesses] = useState<GuessPayload | null>(null);
  const [visionBusy, setVisionBusy] = useState(false);

  const make  = value?.make  || "";
  const model = value?.model || "";
  const year  = value?.year ?? undefined;
  const vin   = value?.vin ? normalizeVIN(value.vin) : "";

  // Guard against setState after unmount
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  /* --------------------- Load models for selected make --------------------- */
  useEffect(() => {
    setModels([]);
    setYears([]); // reset years when make changes
    if (!make) return;

    const ac = new AbortController();
    setLoading(true);

    (async () => {
      try {
        const res = await fetch(`/api/vehicles?make=${encodeURIComponent(make)}`, {
          signal: ac.signal,
          headers: { Accept: "application/json" },
          cache: "no-store",
        });
        const text = await res.text();
        if (!mountedRef.current || ac.signal.aborted) return;
        const data = safeJson<VehiclesModelsResp>(text);
        setModels(Array.isArray(data.models) ? data.models : []);
      } catch {
        if (!ac.signal.aborted && mountedRef.current) setModels([]);
      } finally {
        if (!ac.signal.aborted && mountedRef.current) setLoading(false);
      }
    })();

    return () => ac.abort();
  }, [make]);

  /* ------------------- Load years for selected make+model ------------------ */
  useEffect(() => {
    setYears([]);
    if (!make || !model) return;

    const ac = new AbortController();
    setLoading(true);

    (async () => {
      try {
        const url = `/api/vehicles?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}`;
        const res = await fetch(url, {
          signal: ac.signal,
          headers: { Accept: "application/json" },
          cache: "no-store",
        });
        const text = await res.text();
        if (!mountedRef.current || ac.signal.aborted) return;
        const data = safeJson<VehiclesYearsResp>(text);
        setYears(Array.isArray(data.years) ? data.years : []);
      } catch {
        if (!ac.signal.aborted && mountedRef.current) setYears([]);
      } finally {
        if (!ac.signal.aborted && mountedRef.current) setLoading(false);
      }
    })();

    return () => ac.abort();
  }, [make, model]);

  /* ------------------------ VIN: decode (debounced) ------------------------ */
  const vinToDecode = useMemo(() => normalizeVIN(vin), [vin]);

  useEffect(() => {
    if (!vinToDecode || vinToDecode.length < 8) return; // let the user type
    const ac = new AbortController();

    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/vin?vin=${encodeURIComponent(vinToDecode)}`, {
          signal: ac.signal,
          headers: { Accept: "application/json" },
          cache: "no-store",
        });
        const text = await res.text();
        if (!mountedRef.current || ac.signal.aborted) return;
        const d = safeJson<VinResp>(text);
        if (d?.ok) {
          onChange({
            make:  d.make  || make,
            model: d.model || model,
            year:  d.year  ?? year,
            vin:   vinToDecode,
          });
        }
      } catch {
        /* no-op */
      }
    }, 400);

    return () => { clearTimeout(t); ac.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vinToDecode]); // intentionally do not depend on onChange/make/model/year

  /* ----------------------- Vision: guess MMY from photo -------------------- */
  async function guessFromPhoto() {
    if (!imgBase64) return;
    try {
      setLoading(true);
      setVisionBusy(true);

      // Accept data URL or raw base64
      const base64Payload = imgBase64.includes("base64,")
        ? imgBase64.split("base64,")[1]
        : imgBase64;

      const r = await fetch("/api/detect-vehicle", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          imageBase64: base64Payload,
          mimeType: "image/jpeg",
          locale: (typeof window !== "undefined" && localStorage.getItem("ae_lang")) || "en",
        }),
      });
      const text = await r.text();
      const d = safeJson<any>(text);

      if ((d as any)?.ok) {
        setGuesses({
          options: (d as any).options || [],
          suggestion: (d as any).suggestion,
          confidence: (d as any).confidence,
          needsFullVehicleShot: !!(d as any).needsFullVehicleShot,
          feedback: (d as any).feedback || "",
        });
      } else {
        setGuesses({
          options: [],
          suggestion: undefined,
          confidence: 0,
          needsFullVehicleShot: true,
          feedback: "Could not clearly identify the vehicle from this photo.",
        });
      }
    } catch {
      setGuesses({
        options: [],
        suggestion: undefined,
        confidence: 0,
        needsFullVehicleShot: true,
        feedback: "Network error — please try again.",
      });
    } finally {
      setLoading(false);
      setVisionBusy(false);
    }
  }

  /* ------------------------ Apply a guess to the picker -------------------- */
  function applyGuess(g: { make?: string; model?: string; years?: string; year?: number } | undefined) {
    if (!g) return;
    const yearFromRange = g.years ? g.years.match(/\d{4}/)?.[0] : undefined;
    const yr = g.year ?? (yearFromRange ? Number(yearFromRange) : undefined);
    onChange({
      make:  g.make  || make,
      model: g.model || model,
      year:  yr ?? year,
      vin,
    });
  }

  const disabled = loading ? { disabled: true } : {};

  /* --------------------------------- Render -------------------------------- */
  return (
    <div className={compact ? "vpick vpick--compact" : "vpick"}>
      {/* Make */}
      <div className="vpick-row">
        <label className="vpick-label" htmlFor="vp-make">Make</label>
        <select
          id="vp-make"
          className="vpick-select"
          value={make}
          onChange={(e) => onChange({ make: e.target.value, model: undefined, year: undefined, vin })}
          aria-label="Vehicle make"
          {...disabled}
        >
          <option value="">Select make…</option>
          {makes.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>

      {/* Model */}
      <div className="vpick-row">
        <label className="vpick-label" htmlFor="vp-model">Model</label>
        <select
          id="vp-model"
          className="vpick-select"
          value={model}
          onChange={(e) => onChange({ make, model: e.target.value, year: undefined, vin })}
          disabled={!make || loading}
          aria-label="Vehicle model"
        >
          <option value="">Select model…</option>
          {models.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>

      {/* Year */}
      <div className="vpick-row">
        <label className="vpick-label" htmlFor="vp-year">Year</label>
        <select
          id="vp-year"
          className="vpick-select"
          value={year ?? ""}
          onChange={(e) => onChange({ make, model, year: Number(e.target.value) || undefined, vin })}
          disabled={!make || !model || loading}
          aria-label="Vehicle year"
        >
          <option value="">Select year…</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      {/* VIN */}
      <div className="vpick-row">
        <label className="vpick-label" htmlFor="vp-vin">VIN (optional)</label>
        <input
          id="vp-vin"
          className="vpick-input"
          value={vin}
          placeholder="Eg: 1HGCM82633A0…"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            const newVin = normalizeVIN(e.target.value);
            onChange({ make, model, year, vin: newVin });
          }}
          aria-describedby="vp-vin-hint"
        />
        <small id="vp-vin-hint" className="vpick-label" aria-live="polite">
          Enter at least 8 characters to trigger VIN decoding.
        </small>
      </div>

      {/* Vision button */}
      {imgBase64 && (
        <div className="vpick-row">
          <button
            type="button"
            className="vpick-select"
            style={{ cursor: "pointer" }}
            onClick={guessFromPhoto}
            disabled={loading || visionBusy}
            aria-busy={visionBusy ? "true" : "false"}
          >
            {visionBusy ? "Analyzing photo…" : "Guess vehicle from photo"}
          </button>
        </div>
      )}

      {/* Guess results */}
      {guesses && (
        <div className="vpick-row" style={{ gap: 8 }}>
          {guesses.needsFullVehicleShot && (
            <div
              role="alert"
              style={{ padding: 10, border: "1px solid #FDBA74", background: "#FFF7ED", color: "#92400E", borderRadius: 8 }}
            >
              <strong>Photo insufficient.</strong>{" "}
              {guesses.feedback || "Step back and capture the full vehicle (front 3/4)."}
            </div>
          )}

          {typeof guesses.confidence === "number" && (
            <div className="vpick-label" aria-live="polite">
              Overall confidence: {Math.round((guesses.confidence || 0) * 100)}%
            </div>
          )}

          {(guesses.options || []).map((o, i) => {
            const pct = Math.round((o.probability || 0) * 100);
            return (
              <button
                key={`${o.label}-${i}`}
                type="button"
                className="vpick-select"
                style={{ textAlign: "left", cursor: "pointer" }}
                onClick={() => applyGuess(o)}
                aria-label={`Choose ${o.label} at ${pct}%`}
              >
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>{o.label}</span>
                  <strong>{pct}%</strong>
                </div>
                <div style={{ marginTop: 6, height: 6, background: "var(--edge)", borderRadius: 6, overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${pct}%`,
                      height: "100%",
                      background: "#111827",
                      transition: "width .35s",
                    }}
                  />
                </div>
              </button>
            );
          })}

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="vpick-select"
              style={{ cursor: "pointer", flex: 1 }}
              onClick={() => applyGuess(guesses.suggestion)}
            >
              Use best guess
            </button>
            <button
              type="button"
              className="vpick-select"
              style={{ cursor: "pointer", flex: 1 }}
              onClick={() => setGuesses(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {visionBusy && <AutoSpinner label="Analyzing photo…" />}

      {/* Local styles */}
      <style jsx>{`
        .vpick{display:grid; gap:10px; padding:12px; border:1px solid var(--edge); border-radius:12px; background:#0b1016}
        .vpick--compact{padding:8px}
        .vpick-row{display:grid; gap:6px}
        .vpick-label{font-size:12px; color:var(--muted)}
        .vpick-select,.vpick-input{
          background:#0a1016; color:var(--txt);  /* <-- fix: use --txt (not --text) */
          border:1px solid var(--edge); border-radius:10px; padding:10px; max-height:44px
        }
        .vpick-select option{padding:6px 8px}
      `}</style>
    </div>
  );
}
