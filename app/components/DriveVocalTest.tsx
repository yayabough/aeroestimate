// app/components/DriveVocalTest.tsx
"use client";

import { useEffect, useRef, useState } from "react";

type VehicleMMY = { make?: string; model?: string; year?: number; vin?: string };
type Props = {
  vehicle?: VehicleMMY;
  lang?: "en" | "fr";
  onReport?: (report: any) => void;
};

export default function DriveVocalTest({ vehicle, lang = "en", onReport }: Props) {
  const [recState, setRecState] = useState<"idle" | "rec" | "processing" | "error">("idle");
  const [err, setErr] = useState<string>("");
  const [seconds, setSeconds] = useState<number>(0);
  const [report, setReport] = useState<any>(null);
  const [serverDebug, setServerDebug] = useState<any>(null);

  // vérifs côté client
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [clientInfo, setClientInfo] = useState<{ mime: string; sizeKB: number; durationSec: number } | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const tickRef = useRef<number | null>(null);

  const maxSec = 60; // recommandé 30–60 s

  useEffect(() => {
    return () => {
      stopTimer();
      try { if (recRef.current && recRef.current.state !== "inactive") recRef.current.stop(); } catch {}
      streamRef.current?.getTracks().forEach(t => t.stop());
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function startTimer() {
    stopTimer();
    tickRef.current = window.setInterval(() => {
      setSeconds((s) => {
        const v = s + 1;
        if (v >= maxSec) stopRecording();
        return v;
      });
    }, 1000) as unknown as number;
  }
  function stopTimer() {
    if (tickRef.current != null) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }

  async function startRecording() {
    setErr(""); setReport(null); setServerDebug(null);
    setPreviewUrl(null); setClientInfo(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setErr(lang === "fr" ? "Micro non supporté par ce navigateur." : "Microphone not supported in this browser.");
      setRecState("error");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, sampleRate: 48000, channelCount: 1 },
      });
      streamRef.current = stream;

      let mime = "";
      if (MediaRecorder.isTypeSupported?.("audio/webm;codecs=opus")) mime = "audio/webm;codecs=opus";
      else if (MediaRecorder.isTypeSupported?.("audio/webm")) mime = "audio/webm";
      else if (MediaRecorder.isTypeSupported?.("audio/mp4")) mime = "audio/mp4"; // Safari

      if (!mime) {
        setErr(lang === "fr" ? "Format d’enregistrement audio non supporté." : "Audio recording format not supported.");
        setRecState("error");
        return;
      }

      const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 64000 });
      recRef.current = rec;
      chunksRef.current = [];
      rec.ondataavailable = (e: any) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = handleStop;
      rec.start(250);

      setSeconds(0);
      startTimer();
      setRecState("rec");
    } catch (e: any) {
      setErr(e?.message || String(e));
      setRecState("error");
    }
  }

  function stopRecording() {
    stopTimer();
    try { if (recRef.current && recRef.current.state !== "inactive") recRef.current.stop(); } catch {}
  }

  async function handleStop() {
    setRecState("processing");
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;

    try {
      const mime = recRef.current?.mimeType || "audio/webm";
      const blob = new Blob(chunksRef.current, { type: mime });
      chunksRef.current = [];

      // ► PRÉ-ÉCOUTE + MESURES LOCALES
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);

      const arrBuf = await blob.arrayBuffer();
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const decoded = await audioCtx.decodeAudioData(arrBuf.slice(0));
      const durationSec = decoded.duration;
      setClientInfo({ mime, sizeKB: +(blob.size / 1024).toFixed(1), durationSec: +durationSec.toFixed(1) });

      const ext = mime.includes("webm") ? "webm" : (mime.includes("mp4") ? "m4a" : "webm");

      const fd = new FormData();
      fd.append("audio", blob, `drive.${ext}`);
      fd.append("format", ext);
      fd.append("lang", lang || "en");
      fd.append("vehicle", JSON.stringify(vehicle || {}));
      // Optionnel: fd.append("speedKphAvg", String(50));
      // Optionnel: fd.append("notes", "windows closed, AC off");

      const r = await fetch("/api/drive-audio", { method: "POST", body: fd });
      const json = await r.json().catch(() => ({}));
      if (!r.ok || !json?.ok) throw new Error(json?.error || `HTTP ${r.status}`);

      setReport(json.report || null);
      setServerDebug(json.debug || null);
      onReport?.(json.report);
      setRecState("idle");
    } catch (e: any) {
      setErr(e?.message || String(e));
      setRecState("error");
    }
  }

  return (
    <div>
      <div style={{ display: "grid", gap: 8 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <b>{lang === "fr" ? "Test route (audio)" : "Drive test (audio)"}</b>
            <div style={{ color: "#9fb1c6", fontSize: 12 }}>
              {lang === "fr"
                ? "Appuyez sur Enregistrer, posez le téléphone, conduisez 30–60 s, puis Arrêter."
                : "Tap Record, place the phone, drive 30–60s, then Stop."}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {recState !== "rec" ? (
              <button className="ae-btn ae-btn--neutral" onClick={startRecording}>
                {lang === "fr" ? "Enregistrer" : "Record"}
              </button>
            ) : (
              <button className="ae-btn ae-btn--accent" onClick={stopRecording}>
                {lang === "fr" ? "Arrêter" : "Stop"}
              </button>
            )}
          </div>
        </div>

        {/* Timer / status */}
        <div style={{ fontSize: 13, color: "#9fb1c6" }}>
          {recState === "rec"
            ? `${lang === "fr" ? "Enregistrement" : "Recording"}… ${seconds}s / ${maxSec}s`
            : recState === "processing"
            ? (lang === "fr" ? "Analyse audio…" : "Analyzing audio…")
            : ""}
        </div>

        {err && <div className="ae-alert">{err}</div>}

        {/* Infos client + pré-écoute */}
        {clientInfo && (
          <div style={{ fontSize: 12, color: "#9fb1c6" }}>
            Client audio: {clientInfo.mime} · {clientInfo.sizeKB} KB · {clientInfo.durationSec}s
          </div>
        )}
        {previewUrl && (
          <audio src={previewUrl} controls style={{ width: "100%", marginTop: 6 }} />
        )}

        {/* Bad recording */}
        {report?.badRecording && (
          <div className="ae-alert">
            🎤 {lang === "fr" ? "Enregistrement non exploitable" : "Unusable recording"} — {report.reason || report.kind}.
            <div style={{ marginTop: 6 }}>
              {(report.tips || []).join("; ")}
            </div>
          </div>
        )}

        {/* Résultat */}
        {report && !report.badRecording && (
          <div className="ae-card" style={{ borderColor: "#285a86" }}>
            <div style={{ fontWeight: 800, marginBottom: 6 }}>
              {lang === "fr" ? "Résultat de test" : "Drive test result"}
            </div>
            {report.summary && <div style={{ marginBottom: 6 }}>{report.summary}</div>}
            {Array.isArray(report.issues) && report.issues.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {report.issues.slice(0, 5).map((it: any, i: number) => (
                  <li key={i} style={{ marginBottom: 4 }}>
                    <b>{it.component || "—"}</b>
                    {it.pattern ? ` — ${it.pattern}` : ""}
                    {typeof it.confidence === "number" ? ` · ${(it.confidence * 100).toFixed(0)}%` : ""}
                    {it.urgency ? ` · ${it.urgency}` : ""}
                    {it.when ? ` · ${it.when}` : ""}
                  </li>
                ))}
              </ul>
            )}
            {report.safety?.unsafeToDrive !== undefined && (
              <div style={{ marginTop: 6, fontSize: 13, color: "#9fb1c6" }}>
                {report.safety.unsafeToDrive
                  ? (lang === "fr" ? "⚠️ Non sécuritaire à conduire." : "⚠️ Unsafe to drive.")
                  : (lang === "fr" ? "OK pour conduire avec prudence." : "Safe to drive with caution.")}
                {report.safety.why ? ` — ${report.safety.why}` : ""}
              </div>
            )}
          </div>
        )}

        {/* Debug serveur (métriques + spectros) */}
        {serverDebug?.media && (
          <div style={{ fontSize: 12, color: "#9fb1c6", marginTop: 6 }}>
            Server audio: {serverDebug.media.format} · {Math.round(serverDebug.media.bytes / 1024)} KB · {serverDebug.media.durationSec}s · {serverDebug.media.sampleRate} Hz · ch {serverDebug.media.channels} · mean {serverDebug.media.meanDb ?? "?"} dBFS
          </div>
        )}
        {serverDebug?.images?.raw && (
          <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
            <img src={serverDebug.images.raw} alt="spectrogram raw" width={280} />
            <img src={serverDebug.images.band} alt="spectrogram band" width={280} />
          </div>
        )}
      </div>

      <style jsx>{`
        .ae-alert {
          background:#361316; border:1px solid #5b2a2f; color:#ffb8b8;
          padding:10px; border-radius:12px;
        }
      `}</style>
    </div>
  );
}
