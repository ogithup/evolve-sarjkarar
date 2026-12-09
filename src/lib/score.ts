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

/** The k best cells that keep at least dMinKm between them: the demo's TOP5 (makePlan with alpha = 1),
 *  same rule as core/plan.py make_plan. Highest score first, ties to the smallest index; a pick closes
 *  every cell whose centre is closer than d_min. */
export function topSpaced(s: Float32Array, k: number, nx: number, cellKm: number, dMinKm: number): number[] {
  const n = s.length, ny = Math.ceil(n / nx);
  const R = (dMinKm * 0.999) / cellKm, m = Math.ceil(R), R2 = R * R + 1e-9;
  const open = new Uint8Array(n);
  for (let i = 0; i < n; i++) open[i] = s[i] >= 0 ? 1 : 0;
  const out: number[] = [];
  while (out.length < k) {
    let b = -1, bv = -1;
    for (let i = 0; i < n; i++) if (open[i] && s[i] > bv) { bv = s[i]; b = i; }
    if (b < 0) break;
    out.push(b);
    const x = b % nx, y = Math.floor(b / nx);
    for (let dy = -m; dy <= m; dy++) for (let dx = -m; dx <= m; dx++) {
      if (dx * dx + dy * dy > R2) continue;
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < nx && yy < ny) open[yy * nx + xx] = 0;
    }
  }
  return out;
}

export function normalize(w: number[]): number[] {
  const s = w.reduce((a, b) => a + b, 0) || 1;
  return w.map(x => x / s);
}
