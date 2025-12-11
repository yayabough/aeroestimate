// app/api/drive-audio/route.ts
import OpenAI from "openai";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { spawn } from "child_process";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* ---------- Types ---------- */
type VehicleMMY = { make?: string; model?: string; year?: number; vin?: string };
type Body = {
  audioBase64?: string; // optional JSON path; UI sends FormData
  format?: "webm" | "m4a" | "mp3" | "wav";
  vehicle?: VehicleMMY;
  speedKphAvg?: number | null;
  notes?: string | null;
  lang?: "en" | "fr";
};

function json(status: number, data: any) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const pickPayload = (b64: string) => {
  const i = b64.indexOf("base64,");
  return i >= 0 ? b64.slice(i + 7) : b64;
};

function ffmpegCmd() {
  return process.env.FFMPEG_PATH || "ffmpeg";
}

/* ---------- Basic audio metrics ---------- */
async function ffprobeInfo(inputFile: string) {
  const args = ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", inputFile];
  const out = await new Promise<string>((res, rej) => {
    const p = spawn("ffprobe", args, { windowsHide: true });
    let s = "", e = "";
    p.stdout.on("data", d => (s += d?.toString?.() || ""));
    p.stderr.on("data", d => (e += d?.toString?.() || ""));
    p.on("close", c => (c === 0 ? res(s) : rej(new Error(e || `ffprobe ${c}`))));
  });
  try {
    const j = JSON.parse(out);
    const dur = Number(j?.format?.duration) || 0;
    const br = Number(j?.format?.bit_rate) || 0;
    const aStream = (j?.streams || []).find((st: any) => st.codec_type === "audio");
    const sr = Number(aStream?.sample_rate) || 0;
    const ch = Number(aStream?.channels) || 0;
    return { durationSec: +dur.toFixed(2), bitRate: br, sampleRate: sr, channels: ch };
  } catch {
    return { durationSec: 0, bitRate: 0, sampleRate: 0, channels: 0 };
  }
}

async function volumeStats(inputFile: string) {
  const args = ["-hide_banner", "-nostats", "-i", inputFile, "-filter:a", "volumedetect", "-f", "null", "-"];
  const err = await new Promise<string>((res) => {
    const p = spawn(ffmpegCmd(), args, { windowsHide: true });
    let e = "";
    p.stderr.on("data", d => (e += d?.toString?.() || ""));
    p.on("close", () => res(e));
  });
  const mean = /mean_volume:\s*([-0-9.]+)\s*dB/i.exec(err)?.[1];
  const max = /max_volume:\s*([-0-9.]+)\s*dB/i.exec(err)?.[1];
  return { meanDb: mean ? +mean : null, maxDb: max ? +max : null };
}

/* ---------- Spectrograms ---------- */
async function runFFmpegSpectrogram(inputFile: string, outPng: string, bandLimit = false) {
  const baseFilter = bandLimit
    ? "highpass=f=20,lowpass=f=1200,aresample=16000"
    : "aresample=16000";
  const args = [
    "-y",
    "-i", inputFile,
    "-lavfi", `${baseFilter},showspectrumpic=s=1024x512:legend=disabled`,
    "-frames:v", "1",
    outPng,
  ];
  await new Promise<void>((resolve, reject) => {
    const p = spawn(ffmpegCmd(), args, { windowsHide: true });
    let stderr = "";
    p.stderr.on("data", d => (stderr += d?.toString?.() || ""));
    p.on("close", code => (code === 0 ? resolve() : reject(new Error(stderr || `ffmpeg exited ${code}`))));
  });
}

/* ---------- Extract text from Responses result ---------- */
function extractOutputText(resp: any): string {
  if (resp?.output_text) return resp.output_text as string;
  if (Array.isArray(resp?.output)) {
    const texts: string[] = [];
    for (const o of resp.output) {
      const content = o?.content || [];
      for (const c of content) {
        if ((c?.type === "output_text" || c?.type === "text") && typeof c?.text === "string") {
          texts.push(c.text);
        }
      }
    }
    return texts.join("\n");
  }
  const maybe = resp?.content?.[0]?.text;
  return typeof maybe === "string" ? maybe : "";
}

/* ---------- Route ---------- */
export async function POST(req: Request) {
  let tmpAudio = "";
  let pngRaw = "";
  let pngBand = "";

  try {
    /* 1) Read input */
    const ct = req.headers.get("content-type") || "";
    let vehicle: VehicleMMY = {};
    let lang: "en" | "fr" = "en";
    let format: NonNullable<Body["format"]> = "webm";
    let audioBuffer: Buffer | null = null;
    let speedKphAvg: number | null = null;
    let notes: string | null = null;

    if (ct.startsWith("multipart/form-data")) {
      const fd = await req.formData();
      const file = fd.get("audio") as unknown as File | null;
      if (!file) return json(400, { ok: false, error: "audio file missing" });
      const ab = await file.arrayBuffer();
      audioBuffer = Buffer.from(ab);

      const f = String(fd.get("format") || "").trim();
      if (f) format = f as any;
      if (!f && (file.type || "").includes("mp4")) format = "m4a";

      try { vehicle = JSON.parse(String(fd.get("vehicle") || "{}")); } catch {}
      lang = (String(fd.get("lang") || "en") === "fr") ? "fr" : "en";
      speedKphAvg = fd.get("speedKphAvg") ? Number(fd.get("speedKphAvg")) : null;
      notes = (fd.get("notes") as string) || null;
    } else {
      const body = (await req.json()) as Body;
      if (!body?.audioBase64) return json(400, { ok: false, error: "audioBase64 required" });
      audioBuffer = Buffer.from(pickPayload(body.audioBase64), "base64");
      format = (body.format || "webm") as any;
      vehicle = body.vehicle || {};
      lang = body.lang === "fr" ? "fr" : "en";
      speedKphAvg = body.speedKphAvg ?? null;
      notes = body.notes ?? null;
    }

    const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    tmpAudio = path.join(os.tmpdir(), `drive_${id}.${format}`);
    await fs.writeFile(tmpAudio, audioBuffer!);

    const probe = await ffprobeInfo(tmpAudio);
    const vol = await volumeStats(tmpAudio);

    pngRaw = path.join(os.tmpdir(), `drive_${id}_raw.png`);
    pngBand = path.join(os.tmpdir(), `drive_${id}_band.png`);
    await runFFmpegSpectrogram(tmpAudio, pngRaw, false);
    await runFFmpegSpectrogram(tmpAudio, pngBand, true);

    const dataUrlRaw = `data:image/png;base64,${(await fs.readFile(pngRaw)).toString("base64")}`;
    const dataUrlBand = `data:image/png;base64,${(await fs.readFile(pngBand)).toString("base64")}`;

    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

    const debugCommon = {
      media: {
        bytes: (audioBuffer as any).length,
        format,
        durationSec: probe.durationSec,
        sampleRate: probe.sampleRate,
        channels: probe.channels,
        meanDb: vol.meanDb,
        maxDb: vol.maxDb,
      },
      images: process.env.NODE_ENV !== "production" ? { raw: dataUrlRaw, band: dataUrlBand } : undefined,
    };

    /* 2) GATE */
    const gateSys =
      "You are an audio-content gate that sees ONLY a spectrogram image. " +
      "Classify what the recording likely is. Decide ONE of: 'vehicle_noise', 'speech_music', 'wind_buffet', 'silence_or_mic_issue', 'other'. " +
      "Return STRICT JSON ONLY (no prose).";

    const gateUser =
      (lang === "fr"
        ? "Image jointe: spectrogramme (fréquence vs temps). Détermine le type d’audio."
        : "Attached image: spectrogram (frequency vs time). Determine the audio type.") +
      " Use cues: speech/music=clear formants & strong voiced harmonics; wind=wide noisy highs & gust bursts; " +
      "silence/mic=very low energy; vehicle_noise=dominant low-mid bands & speed-tied tonals.";

    // FULLY required to satisfy strict JSON schema
    const gateSchema = {
      type: "object",
      additionalProperties: false,
      properties: {
        kind: { type: "string", enum: ["vehicle_noise", "speech_music", "wind_buffet", "silence_or_mic_issue", "other"] },
        confidence: { type: "number", minimum: 0, maximum: 1 },
        reason: { type: "string" },
        tips: { type: "array", items: { type: "string" } },
      },
      required: ["kind", "confidence", "reason", "tips"],
    } as const;

    const gateResp = await client.responses.create({
      model: "gpt-4o-mini",
      temperature: 0,
      // ***** FIX: responses API wants text.format.schema (not json_schema) *****
      text: {
        format: {
          type: "json_schema",
          name: "DriveAudioGate",
          strict: true,
          schema: gateSchema,
        },
      },
      input: [
        { role: "system", content: [{ type: "input_text", text: gateSys }] },
        {
          role: "user",
          content: [
            { type: "input_text", text: gateUser },
            { type: "input_image", image_url: dataUrlRaw, detail: "low" as any },
          ],
        },
      ],
    });

    let gate: { kind: string; confidence: number; reason?: string; tips?: string[] } = {
      kind: "other",
      confidence: 0,
    };
    try {
      gate = JSON.parse(extractOutputText(gateResp)) as typeof gate;
    } catch {}

    const defaultTips =
      lang === "fr"
        ? ["Fenêtres fermées, radio/TV éteints", "Poser le téléphone sur la console", "Conduire 30–60 s, éviter de parler"]
        : ["Windows closed, radio/TV off", "Place phone on the console", "Drive 30–60s, avoid talking"];

    if (gate.kind !== "vehicle_noise" || (gate.confidence ?? 0) < 0.6) {
      return json(200, {
        ok: true,
        report: {
          badRecording: true,
          kind: gate.kind,
          confidence: gate.confidence,
          reason: gate.reason || (lang === "fr" ? "Enregistrement non routier" : "Non-vehicle recording"),
          tips: gate.tips && gate.tips.length ? gate.tips : defaultTips,
        },
        debug: { stage: "gate", ...debugCommon },
      });
    }

    /* 3) ANALYZE */
    const sys =
      "You are an automotive NVH diagnostician. INPUT is one or two spectrogram images from a short drive. " +
      "Analyze ONLY if it appears to be road/vehicle noise. " +
      "Return STRICT JSON with keys: summary, issues[], safety, suggestions[], confidenceOverall. " +
      "issues[]: { component, pattern, probableCauses[], confidence:0..1, urgency:'now'|'soon'|'monitor', when:'idle|low-speed|highway|turning|braking|accel|decel' }. " +
      "safety: { unsafeToDrive:boolean, why:string }. suggestions[]: strings. No prose outside JSON.";

    const ctx =
      `${lang === "fr" ? "Véhicule" : "Vehicle"}: ` +
      `${vehicle.year ?? "?"} ${vehicle.make ?? "?"} ${vehicle.model ?? "?"}` +
      (vehicle.vin ? ` (VIN ${String(vehicle.vin).slice(0, 8)}…)` : "") +
      (speedKphAvg ? ` · avg speed ~${Math.round(speedKphAvg)}km/h` : "") +
      (notes ? ` · notes: ${notes}` : "") +
      (lang === "fr"
        ? "\nImages ci-jointes : (1) spectrogramme brut, (2) spectrogramme bande limitée."
        : "\nAttached images: (1) raw spectrogram, (2) band-limited spectrogram.");

    const resultSchema = {
      type: "object",
      additionalProperties: false,
      properties: {
        summary: { type: "string" },
        issues: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              component: { type: "string" },
              pattern: { type: "string" },
              probableCauses: { type: "array", items: { type: "string" } },
              confidence: { type: "number", minimum: 0, maximum: 1 },
              urgency: { type: "string", enum: ["now", "soon", "monitor"] },
              when: { type: "string", enum: ["idle", "low-speed", "highway", "turning", "braking", "accel", "decel"] },
            },
            required: ["component", "pattern", "probableCauses", "confidence", "urgency", "when"],
          },
        },
        safety: {
          type: "object",
          additionalProperties: false,
          properties: {
            unsafeToDrive: { type: "boolean" },
            why: { type: "string" },
          },
          required: ["unsafeToDrive", "why"],
        },
        suggestions: { type: "array", items: { type: "string" } },
        confidenceOverall: { type: "number", minimum: 0, maximum: 1 },
      },
      required: ["summary", "issues", "safety", "suggestions", "confidenceOverall"],
    } as const;

    const resp = await client.responses.create({
      model: "gpt-4o",
      temperature: 0,
      // ***** FIX here as well: use schema *****
      text: {
        format: {
          type: "json_schema",
          name: "DriveNVHReport",
          strict: true,
          schema: resultSchema,
        },
      },
      input: [
        { role: "system", content: [{ type: "input_text", text: sys }] },
        {
          role: "user",
          content: [
            { type: "input_text", text: ctx },
            { type: "input_image", image_url: dataUrlRaw, detail: "low" as any },
            { type: "input_image", image_url: dataUrlBand, detail: "high" as any },
          ],
        },
      ],
    });

    let report: any;
    try {
      report = JSON.parse(extractOutputText(resp));
    } catch {
      report = { summary: extractOutputText(resp) };
    }

    return json(200, { ok: true, report, debug: { stage: "analyze", ...debugCommon } });
  } catch (e: any) {
    return json(500, { ok: false, error: e?.message || String(e) });
  } finally {
    try { if (tmpAudio) await fs.unlink(tmpAudio); } catch {}
    try { if (pngRaw) await fs.unlink(pngRaw); } catch {}
    try { if (pngBand) await fs.unlink(pngBand); } catch {}
  }
}
