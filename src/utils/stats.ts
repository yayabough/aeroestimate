// src/utils/stats.ts
export function quantile(sorted: number[], q: number) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const a = sorted[base] ?? 0;
  const b = sorted[base + 1] ?? a;
  return a + (b - a) * (rest || 0);
}

export function p10p50p90(values: number[]) {
  const xs = values.filter(Number.isFinite).slice().sort((a,b)=>a-b);
  if (!xs.length) return { p10:0, p50:0, p90:0, count:0 };
  return {
    p10: +quantile(xs, 0.10).toFixed(2),
    p50: +quantile(xs, 0.50).toFixed(2),
    p90: +quantile(xs, 0.90).toFixed(2),
    count: xs.length
  };
}
