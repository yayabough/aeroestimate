// app/api/analyze-video-lite/route.ts
import { NextRequest } from "next/server";
import OpenAI from "openai";
import { promises as fs, createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import crypto from "crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* ───────────────────────────── Types ───────────────────────────── */

type VideoEvent = {
  component: string; // ex: "rear wheel / axle", "exhaust tip", "front left corner"
  issue: string; // ex: "wobbling laterally", "heavy white smoke", "fluid dripping"
  severity: "low" | "moderate" | "high";
  safetyCritical: boolean; // true si risque perte de contrôle / feu / roue qui part, etc.
  shouldNotDrive: boolean; // true si, d’après la vidéo seule, il ne faut pas rouler
};

type VideoCues = {
  smoke: boolean;
  possible_fluid_leak: boolean;
  wobble_or_misalignment: boolean;

  primary_system:
    | "engine"
    | "brakes"
    | "wheel_tire"
    | "suspension"
    | "exhaust"
    | "dashboard_electrical"
    | "body"
    | "unknown";

  primary_issue: string | null;
  drivable_now: boolean | null;
  urgency: "monitor" | "fix_soon" | "asap" | "do_not_drive" | null;
  confidence: number;
  should_override_frame_inference: boolean;

  scenario_type:
    | "normal_driving"
    | "idling"
    | "stationary_burnout"
    | "workshop_test"
    | "unknown";

  mechanical_failure_suspected: boolean;
  failure_component: string | null;

  frameIndexIssue: number | null;
  frameIndexBestOverview: number;
  notes: string;

  // <<< nouveau
  events?: VideoEvent[];
};


type ApiResp =
  | {
      ok: true;
      analysis: any;
      previewFrameDataUrl?: string;
      framesUsed: number;
      transcript?: string;
      videoCues?: VideoCues | null;
    }
  | { ok: false; analysisError: string; diag?: any };

/* ───────────────────────── Helpers ───────────────────────── */

function json(status: number, data: unknown) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/* ----------------- Cache vidéo (même vidéo => même résultat) ---------------- */

const VIDEO_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours
const VIDEO_CACHE_MAX = 200;

const VIDEO_CACHE = new Map<string, { ts: number; resp: ApiResp }>();

function makeVideoCacheKey(opts: {
  frames: string[];
  city: string | null;
  make: string;
  model: string;
  year: number;
  vin: string | null;
}) {
  const h = crypto.createHash("sha256");
  for (const f of opts.frames.slice(0, 6)) {
    h.update(f);
    h.update("|");
  }
  h.update(opts.city || "");
  h.update("|");
  h.update(opts.make);
  h.update("|");
  h.update(opts.model);
  h.update("|");
  h.update(String(opts.year));
  h.update("|");
  h.update(opts.vin || "");
  return h.digest("hex");
}

function setVideoCache(key: string, resp: ApiResp) {
  const now = Date.now();
  if (VIDEO_CACHE.size >= VIDEO_CACHE_MAX) {
    let oldestKey = "";
    let oldestTs = Infinity;
    for (const [k, v] of VIDEO_CACHE.entries()) {
      if (v.ts < oldestTs) {
        oldestTs = v.ts;
        oldestKey = k;
      }
    }
    if (oldestKey) VIDEO_CACHE.delete(oldestKey);
  }
  VIDEO_CACHE.set(key, { ts: now, resp });
}

async function writeBase64File(filePath: string, base64: string) {
  const buf = Buffer.from(base64, "base64");
  const view = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  await fs.writeFile(filePath, view);
}

/* ────────────────────────────── Handler POST ────────────────────────────── */

export async function POST(req: NextRequest) {
  let body: any = {};
  try {
    body = await req.json();
  } catch {}

  const {
    frames, // array of data URLs (jpeg)
    audioBase64, // wav base64 (optional)
    city = null,
    make,
    model,
    year,
    vin = null,
    locale = "en",
  } = body || {};

  if (!Array.isArray(frames) || frames.length < 2) {
    return json(400, {
      ok: false,
      analysisError: "Need at least 2 frames from the video.",
    } satisfies ApiResp);
  }
  if (!make || !model || !year) {
    return json(400, {
      ok: false,
      analysisError: "Missing Make/Model/Year.",
    } satisfies ApiResp);
  }

  // Cache vidéo
  const cacheKey = makeVideoCacheKey({
    frames,
    city,
    make,
    model,
    year,
    vin,
  });
  const now = Date.now();
  const hit = VIDEO_CACHE.get(cacheKey);
  if (hit && now - hit.ts < VIDEO_CACHE_TTL_MS) {
    return json(200, hit.resp);
  }

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey || apiKey.length <= 10) {
    const resp: ApiResp = {
      ok: false,
      analysisError: "Missing OPENAI_API_KEY on server",
      diag: { OPENAI_API_KEY_present: false },
    };
    setVideoCache(cacheKey, resp);
    return json(200, resp);
  }
  const client = new OpenAI({ apiKey });

  /* ───────── 1) Audio → transcript (optionnel) ───────── */

  let transcript = "";
  const base = join(
    tmpdir(),
    `ae_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );
  const audioPath = `${base}.wav`;
  try {
    if (audioBase64) {
      await writeBase64File(audioPath, audioBase64);
      const resp: any = await client.audio.transcriptions.create({
        file: createReadStream(audioPath) as any,
        model: "whisper-1",
        response_format: "text",
        language: locale?.startsWith("fr") ? "fr" : "en",
      });
      transcript = typeof resp === "string" ? resp : resp?.text || "";
    }
  } catch {
    // transcription facultative
  }

  /* ───────── 2) Analyse multi-frames : contexte vidéo / mouvement ───────── */

  const capped = frames.slice(0, 6);
  const framesUsed = capped.length;

  let videoCues: VideoCues | null = null;
  try {
    // ---------- 1ère passe : analyse vidéo générale (fumée, fuite, etc.) ----------
    const content: any[] = [
      {
        type: "text",
        text: [
          "You are an automotive inspector analyzing a short VIDEO represented by sequential frames.",
          "You MUST use MOTION and TEMPORAL context (not just isolated photos).",
          "Pay EXTREME attention to WHEEL / AXLE behaviour:",
          "- If any wheel, axle, or corner of the suspension appears to wobble, oscillate side-to-side, drag on the ground, or move out-of-line with the body,",
          "  then this is a SAFETY-CRITICAL wheel/suspension issue, not an exhaust or cosmetic problem.",
          "For fluid / exhaust:",
          "- Only set possible_fluid_leak = true if you clearly see LIQUID dripping or streaming from a specific component over multiple frames.",
          "- Do NOT treat snow spray, road splash, or generic moisture as a leak.",
          "Return STRICT JSON with keys:",
          "{",
          '  \"smoke\": boolean,',
          '  \"possible_fluid_leak\": boolean,',
          '  \"wobble_or_misalignment\": boolean,',
          '  \"primary_system\": \"engine\" | \"brakes\" | \"wheel_tire\" | \"suspension\" | \"exhaust\" | \"dashboard_electrical\" | \"body\" | \"unknown\",',
          '  \"primary_issue\": string | null,',
          '  \"drivable_now\": boolean | null,',
          '  \"urgency\": \"monitor\" | \"fix_soon\" | \"asap\" | \"do_not_drive\" | null,',
          '  \"confidence\": number,',
          '  \"should_override_frame_inference\": boolean,',
          '  \"scenario_type\": \"normal_driving\" | \"idling\" | \"stationary_burnout\" | \"workshop_test\" | \"unknown\",',
          '  \"mechanical_failure_suspected\": boolean,',
          '  \"failure_component\": string | null,',
          '  \"frameIndexIssue\": number | null,',
          '  \"frameIndexBestOverview\": number | null,',
          '  \"notes\": string,',
          '  \"events\": Array<{ \"component\": string, \"issue\": string, \"severity\": \"low\"|\"moderate\"|\"high\", \"safetyCritical\": boolean, \"shouldNotDrive\": boolean }>',
          "}",
          "Rules:",
          "- If there is a wobbling, misaligned, dragging or unstable wheel/axle, create at least one event with:",
          '    component including the word \"wheel\" or \"axle\",',
          '    severity = \"high\", safetyCritical = true, shouldNotDrive = true,',
          '    primary_system = \"wheel_tire\" or \"suspension\".',
          "- Distinguish stationary burnouts or intentional spinning from true mechanical failure using scenario_type.",
          "- If you cannot infer anything meaningful from motion, set primary_system = \"unknown\", confidence = 0 and should_override_frame_inference = false.",
        ].join(" "),
      },
    ];

    for (const durl of capped) {
      content.push({ type: "image_url", image_url: { url: durl } });
    }
    if (transcript) {
      content.push({
        type: "text",
        text: `Driver-reported audio (Whisper): ${transcript.slice(0, 800)}`,
      });
    }

    const chat = await client.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content }],
      temperature: 0,
      top_p: 0,
      seed: 42,
      response_format: { type: "json_object" },
    });

    const rawJson = chat.choices?.[0]?.message?.content || "{}";
    let parsed: any = {};
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      parsed = {};
    }

    const conf = Number(parsed.confidence);
    const safeConf = Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : 0;

    const events: VideoEvent[] = Array.isArray(parsed.events)
      ? parsed.events.map((e: any) => ({
          component: String(e?.component ?? ""),
          issue: String(e?.issue ?? ""),
          severity:
            e?.severity === "high" || e?.severity === "moderate"
              ? e.severity
              : "low",
          safetyCritical: !!e?.safetyCritical,
          shouldNotDrive: !!e?.shouldNotDrive,
        }))
      : [];

    videoCues = {
      smoke: !!parsed.smoke,
      possible_fluid_leak: !!parsed.possible_fluid_leak,
      wobble_or_misalignment: !!parsed.wobble_or_misalignment,

      primary_system: (parsed.primary_system ||
        "unknown") as VideoCues["primary_system"],
      primary_issue:
        typeof parsed.primary_issue === "string" ? parsed.primary_issue : null,
      drivable_now:
        typeof parsed.drivable_now === "boolean" ? parsed.drivable_now : null,
      urgency: (parsed.urgency || null) as VideoCues["urgency"],
      confidence: safeConf,
      should_override_frame_inference: !!parsed.should_override_frame_inference,

      scenario_type:
        (parsed.scenario_type as VideoCues["scenario_type"]) || "unknown",
      mechanical_failure_suspected: !!parsed.mechanical_failure_suspected,
      failure_component:
        typeof parsed.failure_component === "string"
          ? parsed.failure_component
          : null,
      frameIndexIssue:
        typeof parsed.frameIndexIssue === "number"
          ? parsed.frameIndexIssue
          : null,
      frameIndexBestOverview:
        typeof parsed.frameIndexBestOverview === "number" &&
        parsed.frameIndexBestOverview >= 0 &&
        parsed.frameIndexBestOverview < framesUsed
          ? parsed.frameIndexBestOverview
          : Math.floor(framesUsed / 2),
      notes: String(parsed.notes || ""),
      events,
    };

    // ---------- 2e passe : détecteur spécialisé de roue qui wobble ----------
    try {
      const wobbleContent: any[] = [
        {
          type: "text",
          text: [
            "You are ONLY checking for abnormal wheel or axle movement in this VIDEO.",
            "Ignore exhaust, smoke, fluid, spray, snow, water on the lens, or reflections.",
            "Compare wheel and axle positions across frames.",
            "Return strict JSON: { \"wobble\": boolean, \"notes\": string }.",
            "wobble = true if ANY wheel or axle clearly does NOT rotate concentrically,",
            "or moves side-to-side relative to the body, or looks about to detach.",
            "If unsure, set wobble = false.",
          ].join(" "),
        },
      ];
      for (const durl of capped) {
        wobbleContent.push({ type: "image_url", image_url: { url: durl } });
      }

      const wobbleChat = await client.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: wobbleContent }],
        temperature: 0,
        top_p: 0,
        seed: 43,
        response_format: { type: "json_object" },
      });

      const wobbleRaw = wobbleChat.choices?.[0]?.message?.content || "{}";
      let wobbleParsed: any = {};
      try {
        wobbleParsed = JSON.parse(wobbleRaw);
      } catch {
        wobbleParsed = {};
      }

      if (wobbleParsed && typeof wobbleParsed.wobble === "boolean") {
        if (wobbleParsed.wobble) {
          // On force l'info "wheel wobble"
          videoCues.wobble_or_misalignment = true;

          if (
            !videoCues.primary_system ||
            videoCues.primary_system === "exhaust" ||
            videoCues.primary_system === "unknown"
          ) {
            videoCues.primary_system = "wheel_tire";
            videoCues.primary_issue =
              videoCues.primary_issue ||
              "wobbling or misaligned wheel / axle observed in video";
          }

          videoCues.drivable_now = false;
          videoCues.urgency = "do_not_drive";
          videoCues.should_override_frame_inference = true;
          videoCues.mechanical_failure_suspected = true;
          videoCues.failure_component =
            videoCues.failure_component || "wheel / axle";

          if (!videoCues.events) videoCues.events = [];
          const hasWheelEvent = videoCues.events.some((e) =>
            /wheel|axle/i.test(e.component || "")
          );
          if (!hasWheelEvent) {
            videoCues.events.push({
              component: "rear wheel / axle area",
              issue:
                wobbleParsed.notes ||
                "wobbling or misaligned wheel observed in motion",
              severity: "high",
              safetyCritical: true,
              shouldNotDrive: true,
            });
          }
        }
      }
    } catch {
      // si la 2e passe foire, on garde au moins la 1ere
    }

    console.log(
      "[AeroEstimate videoCues]",
      JSON.stringify(videoCues, null, 2)
    );
  } catch {
    videoCues = null;
  }


  /* ───────── 3) Multi-frame “worst case” aggregator (coût) ───────── */

  type FrameAnalysis = { index: number; frame: string; analysis: any };
  const frameAnalyses: FrameAnalysis[] = [];

  const candidateIndices = new Set<number>();
  candidateIndices.add(0);
  candidateIndices.add(framesUsed - 1);
  candidateIndices.add(Math.floor(framesUsed / 2));
  if (
    videoCues?.frameIndexIssue != null &&
    videoCues.frameIndexIssue >= 0 &&
    videoCues.frameIndexIssue < framesUsed
  ) {
    candidateIndices.add(videoCues.frameIndexIssue);
  }
  if (
    videoCues?.frameIndexBestOverview >= 0 &&
    videoCues.frameIndexBestOverview < framesUsed
  ) {
    candidateIndices.add(videoCues.frameIndexBestOverview);
  }

  const sampleIndices = Array.from(candidateIndices.values());

  const scoreAnalysis = (a: any): number => {
    const totals = a?.totals || {};
    const est = Number(
      totals.estimatedTotal ?? totals.subtotal ?? totals.laborUSD ?? 0
    );
    const sev = Number(a?.prognosis?.severityScore ?? 0);
    const drivableBad = a?.drivable === false ? 1 : 0;

    let score = drivableBad * 1_000_000 + sev * 10_000 + est;

    // Burnout statique sans panne -> on baisse un peu les "do not drive"
    if (
      videoCues &&
      videoCues.scenario_type === "stationary_burnout" &&
      !videoCues.mechanical_failure_suspected
    ) {
      if (drivableBad) score *= 0.6;
    }

    return score;
  };

  for (const idx of sampleIndices) {
    const frame = capped[idx];
    const [, imgB64] = String(frame).split("base64,");

    const payload = {
      imageBase64: imgB64,
      mimeType: "image/jpeg",
      city,
      make,
      model,
      year,
      vin,
      userNote: transcript
        ? `Audio transcript: ${transcript.slice(0, 2000)}`
        : null,
      userContext: {
        source: "video",
        framesUsed,
        frameIndexUsed: idx,
        cues: videoCues || null,
        transcript: transcript ? transcript.slice(0, 1500) : null,
      },
      locale,
    };

    const r = await fetch(new URL("/api/analyze", req.url).toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    const text = await r.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {}

    if (parsed?.ok && parsed.analysis) {
      frameAnalyses.push({ index: idx, frame, analysis: parsed.analysis });
    }
  }

  // Fallback : au moins le frame du milieu
  if (!frameAnalyses.length) {
    const mid = Math.floor(framesUsed / 2);
    const frame = capped[mid];
    const [, imgB64] = String(frame).split("base64,");
    const payload = {
      imageBase64: imgB64,
      mimeType: "image/jpeg",
      city,
      make,
      model,
      year,
      vin,
      userNote: transcript
        ? `Audio transcript: ${transcript.slice(0, 2000)}`
        : null,
      userContext: {
        source: "video",
        framesUsed,
        frameIndexUsed: mid,
        cues: videoCues || null,
        transcript: transcript ? transcript.slice(0, 1500) : null,
      },
      locale,
    };

    const r2 = await fetch(new URL("/api/analyze", req.url).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    });

    const text2 = await r2.text();
    let parsed2: any = {};
    try {
      parsed2 = JSON.parse(text2);
    } catch {}
    if (!parsed2?.ok) {
      const resp: ApiResp = {
        ok: false,
        analysisError:
          parsed2?.analysisError || "Analyze from frame failed.",
      };
      setVideoCache(cacheKey, resp);
      return json(200, resp);
    }
    frameAnalyses.push({ index: mid, frame, analysis: parsed2.analysis });
  }

  // Choix du scénario de coût "pire"
  let best = frameAnalyses[0];
  let bestScore = scoreAnalysis(best.analysis);
  for (const fa of frameAnalyses.slice(1)) {
    const sc = scoreAnalysis(fa.analysis);
    if (sc > bestScore) {
      best = fa;
      bestScore = sc;
    }
  }

  let analysis = best.analysis || {};
  const preview = best.frame;

  // Merge videoCues dans prognosis
  try {
    const prev = analysis.prognosis || {};
    analysis = { ...analysis, prognosis: { ...prev, videoCues } };
  } catch {}

  // Synchroniser drivable racine avec prognosis si dispo
  try {
    const progDrv = analysis?.prognosis?.drivable;
    if (typeof progDrv === "boolean") {
      analysis = { ...analysis, drivable: progDrv };
    }
  } catch {}

  /* ───────── 4) Patch générique vidéo : événements de sécurité ───────── */

  try {
    if (videoCues) {
      const events = Array.isArray(videoCues.events)
        ? videoCues.events
        : [];

      const safetyEvents: VideoEvent[] = [...events];

      // Si aucune event mais wobble_or_misalignment = true -> on fabrique un event roue/suspension
      if (
        videoCues.wobble_or_misalignment &&
        safetyEvents.length === 0
      ) {
        safetyEvents.push({
          component:
            videoCues.primary_system === "wheel_tire" ||
            videoCues.primary_system === "suspension"
              ? "Wheel / Suspension Area"
              : "Wheel / Axle Area",
          issue:
            videoCues.primary_issue ||
            "wobbling / misaligned wheel observed in video",
          severity: "high",
          safetyCritical: true,
          shouldNotDrive: true,
        });
      }

      const criticalEvents = safetyEvents.filter((e) => e.safetyCritical);
      const shouldNotDrive = criticalEvents.some((e) => e.shouldNotDrive);

      // 1) Drivability / recommendedAction
      if (shouldNotDrive) {
        const prog = analysis.prognosis || {};
        const strongest =
          criticalEvents.find((e) => e.severity === "high") ||
          criticalEvents.find((e) => e.severity === "moderate") ||
          criticalEvents[0];

        const humanAction = strongest
          ? `Do not drive. Video shows a safety-critical issue on ${strongest.component || "the vehicle"} (${strongest.issue || "unstable movement"}); arrange a tow or professional inspection.`
          : "Do not drive. Video shows a safety-critical issue; arrange a tow or professional inspection.";

        prog.drivable = false;
        if (!prog.recommendedAction || !prog.recommendedAction.length) {
          prog.recommendedAction = humanAction;
        }
        analysis.prognosis = prog;
        analysis.drivable = false;
      }

      // 2) Line items vidéo cohérents
      const items = Array.isArray(analysis.lineItems)
        ? analysis.lineItems
        : [];
      const laborRate = analysis.laborRate || 120;
      const existingParts = items.map((li: any) =>
        String(li?.part || "").toLowerCase()
      );

      const templates: Array<{
        key: string;
        label: string;
        baseParts: number;
        baseLabor: number;
      }> = [
        { key: "wheel", label: "Wheel / Hub Area", baseParts: 600, baseLabor: 2 },
        { key: "tire", label: "Tire / Wheel Area", baseParts: 300, baseLabor: 1.5 },
        {
          key: "axle",
          label: "Axle / Suspension Area",
          baseParts: 600,
          baseLabor: 2,
        },
        {
          key: "suspension",
          label: "Suspension Corner",
          baseParts: 700,
          baseLabor: 2.5,
        },
        { key: "exhaust", label: "Exhaust System", baseParts: 500, baseLabor: 2 },
      ];

      const newItems: any[] = [];

      for (const ev of criticalEvents) {
        const comp = (ev.component || "").toLowerCase();
        let tpl: (typeof templates)[number] | undefined;

        for (const t of templates) {
          if (comp.includes(t.key)) {
            tpl = t;
            break;
          }
        }
        if (!tpl) continue;

        const already = existingParts.some((p) => p.includes(tpl!.key));
        if (already) continue;

        const laborHours = tpl.baseLabor;
        const partsCost = tpl.baseParts;
        const labor = +(laborRate * laborHours).toFixed(2);

        newItems.push({
          part: tpl.label,
          action: `Inspect and repair ${ev.issue || "visible issue"} observed in video`,
          severity:
            ev.severity === "high"
              ? "Major"
              : ev.severity === "moderate"
              ? "Moderate"
              : "Minor",
          laborHours,
          partsCost,
          lineTotal: +(labor + partsCost).toFixed(2),
          why: `[video] ${ev.issue || "Safety-critical issue"} on ${ev.component || "vehicle"} while in motion.`,
        });
      }

      if (newItems.length) {
        const mergedItems = [...newItems, ...items];
        analysis.lineItems = mergedItems;

        const laborSum = mergedItems.reduce(
          (s: number, li: any) => s + laborRate * (li.laborHours || 0),
          0
        );
        const partsSum = mergedItems.reduce(
          (s: number, li: any) => s + (li.partsCost || 0),
          0
        );
        const paintSum = mergedItems.reduce(
          (s: number, li: any) => s + (li.paintUSD || 0),
          0
        );
        const subtotal = +(laborSum + partsSum + paintSum).toFixed(2);
        const contingency = +((subtotal * 0.1)).toFixed(2);
        const estimatedTotal = +(subtotal + contingency).toFixed(2);

        analysis.totals = {
          ...(analysis.totals || {}),
          laborUSD: +laborSum.toFixed(2),
          partsUSD: +partsSum.toFixed(2),
          paintUSD: +paintSum.toFixed(2),
          subtotal,
          contingency,
          estimatedTotal,
        };
      }
    }
  } catch {
    // ne jamais casser la réponse si le patch vidéo plante
  }

  try {
    await fs.rm(audioPath, { force: true });
  } catch {}

  const resp: ApiResp = {
    ok: true,
    analysis,
    previewFrameDataUrl: preview,
    framesUsed,
    transcript,
    videoCues,
  };

  setVideoCache(cacheKey, resp);
  return json(200, resp);
}

export async function GET() {
  return json(405, { ok: false, analysisError: "Method Not Allowed" });
}
