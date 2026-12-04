// Client-side AHP for live feedback while answering (the server recomputes on save).
export const NK = 7;
export const PAIRS: [number, number][] = [];
for (let i = 0; i < NK; i++) for (let j = i + 1; j < NK; j++) PAIRS.push([i, j]);
const SAATY = [1, 3, 5, 7, 9];

export function matOf(pv: number[]) {
  const A = Array.from({ length: NK }, () => new Array(NK).fill(1));
  PAIRS.forEach(([i, j], q) => { const m = SAATY[Math.abs(pv[q])], a = pv[q] <= 0 ? m : 1 / m; A[i][j] = a; A[j][i] = 1 / a; });
  return A;
}

export function ahp(A: number[][]) {
  const n = A.length, gm = A.map(r => Math.exp(r.reduce((s, v) => s + Math.log(v), 0) / n)), t = gm.reduce((a, b) => a + b, 0), w = gm.map(v => v / t);
  let lam = 0;
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += A[i][j] * w[j]; lam += s / w[i]; }
  lam /= n;
  return { w, cr: Math.max(0, (lam - n) / (n - 1) / 1.32) };
}

export function worstPair(pv: number[]) {
  const A = matOf(pv), w = ahp(A).w;
  let b = 0, bv = 0;
  PAIRS.forEach(([i, j], q) => { const e = Math.abs(Math.log(A[i][j] / (w[i] / w[j]))); if (e > bv) { bv = e; b = q; } });
  return b;
}
