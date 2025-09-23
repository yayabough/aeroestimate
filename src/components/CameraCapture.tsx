// src/components/CameraCapture.tsx
'use client';

import { useEffect, useRef, useState } from 'react';

type Props = {
  onCapture: (file: File, city: string) => void | Promise<void>;
  loading: boolean;
};

type Cam = { deviceId: string; label: string; facing?: 'environment' | 'user' | 'unknown' };

export default function CameraCapture({ onCapture, loading }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [city, setCity] = useState('');
  const [cams, setCams] = useState<Cam[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [supported, setSupported] = useState<boolean>(true);

  // Detect camera support early (prevents unhandled errors in iOS webviews)
  useEffect(() => {
    const ok =
      typeof navigator !== 'undefined' &&
      !!navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function';
    setSupported(ok);
    if (!ok) {
      setErr(
        'Camera not available in this browser. On iPhone, open in Safari and allow camera.'
      );
    }
  }, []);

  // enumerate cameras
  useEffect(() => {
    if (!supported) return;
    let mounted = true;
    (async () => {
      try {
        // Ask once to reveal labels (ignore failure)
        try {
          const tmp = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          tmp.getTracks().forEach((t) => t.stop());
        } catch {}
        const devices = await navigator.mediaDevices.enumerateDevices();
        const camsFound: Cam[] = devices
          .filter((d) => d.kind === 'videoinput')
          .map((d) => ({
            deviceId: d.deviceId,
            label: d.label || 'Camera',
            facing: /back|rear|environment/i.test(d.label)
              ? 'environment'
              : /front|user/i.test(d.label)
              ? 'user'
              : 'unknown',
          }));
        if (!mounted) return;
        setCams(camsFound);
        const back = camsFound.find((c) => c.facing === 'environment');
        setActiveId((back || camsFound[0])?.deviceId || null);
      } catch (e: any) {
        if (!mounted) return;
        setErr(e?.message || 'Unable to enumerate cameras.');
      }
    })();
    return () => {
      mounted = false;
    };
  }, [supported]);

  // start/switch stream
  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    let previous: MediaStream | null = null;

    async function start() {
      if (!activeId || !videoRef.current) return;
      setErr(null);
      setReady(false);
      const video = videoRef.current;

      try {
        previous = stream || null;

        const constraints: MediaStreamConstraints = {
          video: {
            deviceId: { exact: activeId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        };

        const newStream = await navigator.mediaDevices.getUserMedia(constraints);
        if (cancelled) {
          newStream.getTracks().forEach((t) => t.stop());
          return;
        }

        video.srcObject = newStream;

        await new Promise<void>((resolve) => {
          const onMeta = () => {
            video.removeEventListener('loadedmetadata', onMeta);
            resolve();
          };
          video.addEventListener('loadedmetadata', onMeta);
        });

        video.muted = true;
        (video as any).playsInline = true;
        try {
          await video.play();
        } catch {}

        setStream(newStream);
        setReady(true);

        if (previous) previous.getTracks().forEach((t) => t.stop());
      } catch (e: any) {
        setErr(
          e?.message ||
            'Camera permission blocked. Open this site in Safari/Chrome and allow camera.'
        );
      }
    }

    start();
    return () => {
      cancelled = true;
    };
  }, [activeId, supported]);

  // stop on unmount
  useEffect(() => {
    return () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [stream]);

  async function snap() {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;

    const W = video.videoWidth || 1280;
    const H = video.videoHeight || 720;
    canvas.width = W;
    canvas.height = H;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, W, H);

    const blob: Blob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b as Blob), 'image/jpeg', 0.85)
    );
    const file = new File([blob], 'capture.jpg', { type: 'image/jpeg' });
    await onCapture(file, city);
  }

  function switchCamera() {
    if (!cams.length) return;
    const idx = cams.findIndex((c) => c.deviceId === activeId);
    const next = cams[(idx + 1) % cams.length];
    setActiveId(next.deviceId);
  }

  return (
    <div>
      <div className="grid" style={{ gridTemplateColumns: '1fr', gap: 12 }}>
        <div className="card" style={{ overflow: 'hidden' }}>
          <div style={{ position: 'relative', width: '100%', background: '#000', borderRadius: 12 }}>
            {supported ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                style={{ width: '100%', display: 'block', borderRadius: 12, background: '#000' }}
              />
            ) : (
              <div
                style={{
                  color: '#fff',
                  padding: 16,
                  textAlign: 'center',
                  minHeight: 160,
                }}
              >
                Camera not available here. Tap the share button and “Open in Safari”, then allow
                camera.
              </div>
            )}
            {err && supported && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#fff',
                  background: 'rgba(0,0,0,0.6)',
                  padding: 12,
                  textAlign: 'center',
                }}
              >
                {err}
              </div>
            )}
          </div>
        </div>

        <div className="card">
          {cams.length > 1 && (
            <select
              className="card"
              value={activeId ?? ''}
              onChange={(e) => setActiveId(e.target.value)}
              style={{ marginBottom: 8, padding: 8 }}
            >
              {cams.map((c) => (
                <option key={c.deviceId} value={c.deviceId}>
                  {c.label || (c.facing === 'environment' ? 'Back Camera' : 'Front Camera')}
                </option>
              ))}
            </select>
          )}

          <input
            placeholder="City (optional)"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="card"
            style={{ width: '100%', padding: 10, fontSize: 14 }}
          />

          <div className="mt-3" style={{ display: 'flex', gap: 8 }}>
            <button className="btn" onClick={snap} disabled={!ready || loading || !supported}>
              {loading ? 'Analyzing…' : 'Snap & Analyze'}
            </button>
            <button
              className="btn"
              type="button"
              onClick={switchCamera}
              disabled={cams.length < 2 || loading || !supported}
            >
              Switch Camera
            </button>
          </div>
          <p className="mt-2" style={{ fontSize: 12, color: '#666' }}>
            Tip: center the damage and hold steady for 1–2 seconds before snapping.
          </p>
        </div>
      </div>

      <canvas ref={canvasRef} style={{ display: 'none' }} />
    </div>
  );
}
