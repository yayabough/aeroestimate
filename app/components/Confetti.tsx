"use client";

type ConfettiOpts = {
  durationMs?: number;   // total animation time
  particleCount?: number;
  spread?: number;       // degrees around the angle
  colors?: string[];
  angleDeg?: number;     // 90 = up
  origin?: { x: number; y: number }; // 0..1 viewport coords
};

export function fireConfetti(opts: ConfettiOpts = {}) {
  const {
    durationMs = 1400,
    particleCount = 160,
    spread = 70,
    colors = ["#4da3ff", "#19d1a5", "#7cf7a0", "#ffd166", "#ff6b6b"],
    angleDeg = 90,
    origin = { x: 0.5, y: 0.9 },
  } = opts;

  const canvas = document.createElement("canvas");
  canvas.style.cssText = `
    position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 9999;
  `;
  document.body.appendChild(canvas);

  const ctx = canvas.getContext("2d")!;
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const resize = () => {
    canvas.width = Math.floor(canvas.clientWidth * dpr);
    canvas.height = Math.floor(canvas.clientHeight * dpr);
  };
  resize();
  window.addEventListener("resize", resize);

  const rad = (deg: number) => (deg * Math.PI) / 180;
  const centerX = canvas.width * origin.x;
  const centerY = canvas.height * origin.y;

  const parts = new Array(particleCount).fill(0).map((_, i) => {
    const angle = rad(angleDeg + (Math.random() - 0.5) * spread);
    const speed = 8 + Math.random() * 9;
    const size = 3 + Math.random() * 4;
    return {
      x: centerX, y: centerY,
      vx: Math.cos(angle) * speed * dpr,
      vy: -Math.sin(angle) * speed * dpr,
      g: 0.22 * dpr,
      s: size * dpr,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.2,
      color: colors[i % colors.length],
      life: 0,
    };
  });

  const start = performance.now();
  let raf = 0;
  const tick = (t: number) => {
    const dt = Math.min(32, t - (parts as any)._prev || 16) / 16.7; // ~frames
    (parts as any)._prev = t;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    parts.forEach(p => {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.g * dt;
      p.r += p.vr * dt;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s);
      ctx.restore();
    });

    if (t - start < durationMs) {
      raf = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      canvas.remove();
    }
  };
  raf = requestAnimationFrame(tick);
}
