"use client";

import { useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";

type AnalyzeResponse = {
  ok?: boolean;
  analysis?: { summary?: string; model?: string };
  analysisError?: string;
  env?: { OPENAI_API_KEY_present?: boolean };
};

export default function Home() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string>("");

  async function pickWithCamera() {
    try {
      if (Capacitor.isNativePlatform()) {
        const shot = await Camera.getPhoto({
          quality: 80,
          resultType: CameraResultType.Base64,
          source: CameraSource.Camera,
        });
        setImg(`data:image/${shot.format};base64,${shot.base64String}`);
      } else {
        fileRef.current?.click();
      }
    } catch (e: any) {
      alert(e?.message ?? String(e));
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const b64 = await fileToBase64(f);
    setImg(b64);
  }

  async function analyze() {
    if (!img) return;
    setBusy(true);
    setResult("");

    const [, payloadBase64] = img.split("base64,");
    const mime = img.match(/^data:(.*?);base64,/)?.[1] ?? "image/png";

    try {
      const resp = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ imageBase64: payloadBase64, mimeType: mime, city: null }),
      });
      const data: AnalyzeResponse = await resp.json();
      if (data.analysis?.summary) setResult(data.analysis.summary);
      else setResult(data.analysisError || "No summary");
    } catch (e: any) {
      setResult(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ fontFamily: "system-ui", padding: 16, maxWidth: 640, margin: "0 auto" }}>
      <h1>Car Flaws Detector</h1>
      <p style={{ color: "#666" }}>Take a photo or upload. Then tap Analyze.</p>

      <div style={{ display: "flex", gap: 8, margin: "12px 0" }}>
        <button onClick={pickWithCamera} style={btn}>Use Camera / Upload</button>
        <button onClick={() => setImg(null)} style={btnSecondary}>Clear</button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: "none" }}
        onChange={onFile}
      />

      {img && (
        <img
          src={img}
          alt="preview"
          style={{ width: "100%", borderRadius: 12, border: "1px solid #ddd", marginTop: 8 }}
        />
      )}

      <div style={{ marginTop: 12 }}>
        <button onClick={analyze} style={btn} disabled={!img || busy}>
          {busy ? "Analyzing…" : "Analyze"}
        </button>
      </div>

      <div style={{ marginTop: 12 }}>
        <a href="/api/_diagnostics" style={{ color: "#0a63ff" }}>Diagnostics</a>
      </div>

      {result && (
        <div style={{ marginTop: 16, padding: 12, border: "1px solid #ddd", borderRadius: 12 }}>
          <strong>Result:</strong>
          <div>{result}</div>
        </div>
      )}
    </main>
  );
}

const btn: React.CSSProperties = {
  padding: "10px 14px",
  borderRadius: 10,
  border: "1px solid #222",
  background: "#111",
  color: "#fff",
  cursor: "pointer",
};

const btnSecondary: React.CSSProperties = {
  ...btn,
  background: "#f5f5f5",
  color: "#111",
  border: "1px solid #ccc",
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}
