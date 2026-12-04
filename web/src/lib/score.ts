// Browser-side score preview: same arithmetic as api/sarjkarar/core/score.py (float64 sum in
// criterion order, stored as float32), so the slider preview matches the server (NFR-01 < 1 s).

export function b64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}

export const f32 = (b64: string) => new Float32Array(b64ToBytes(b64).buffer);
export const f64 = (b64: string) => new Float64Array(b64ToBytes(b64).buffer);
export const u8 = (b64: string) => b64ToBytes(b64);
export const u16 = (b64: string) => new Uint16Array(b64ToBytes(b64).buffer);

export function scoreOf(crit: Float32Array, w: number[], el: Uint8Array): Float32Array {
  const n = el.length, nk = w.length, s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!el[i]) { s[i] = -1; continue; }
    let v = 0;
    for (let k = 0; k < nk; k++) v += w[k] * crit[k * n + i];
    s[i] = 100 * v;
  }
  return s;
}

/** Whole-number parts that add up to the rounded score (largest remainder, like the demo). */
export function contrib(crit: Float32Array, w: number[], i: number, n: number) {
  const raw = w.map((x, k) => 100 * x * crit[k * n + i]);
  const total = Math.round(raw.reduce((a, b) => a + b, 0));
  const fl = raw.map(Math.floor);
  let rem = total - fl.reduce((a, b) => a + b, 0);
  raw.map((x, k) => [x - fl[k], k] as [number, number]).sort((a, b) => b[0] - a[0]).forEach(([, k]) => { if (rem > 0) { fl[k]++; rem--; } });
  return { parts: fl, total };
}

export function topIdx(s: Float32Array, k: number): number[] {
  const idx = Array.from(s.keys()).filter(i => s[i] >= 0);
  idx.sort((a, b) => s[b] - s[a] || a - b);
  return idx.slice(0, k);
}

export function normalize(w: number[]): number[] {
  const s = w.reduce((a, b) => a + b, 0) || 1;
  return w.map(x => x / s);
}
