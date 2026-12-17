/** Small geometry helpers for measuring and drawing on the map (lon/lat, degrees). */
export type LL = [number, number];
const R = 6371008.8;   // metres
const rad = Math.PI / 180;

export function distanceM(a: LL, b: LL): number {
  const dl = (b[1] - a[1]) * rad, dn = (b[0] - a[0]) * rad;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function lengthM(pts: LL[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += distanceM(pts[i - 1], pts[i]);
  return d;
}

/** Area of a small polygon (a few km): shoelace on a local equirectangular plane. */
export function areaM2(pts: LL[]): number {
  if (pts.length < 3) return 0;
  const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const k = Math.cos(lat0 * rad);
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += (p[0] * k) * q[1] - (q[0] * k) * p[1];
  }
  return Math.abs(a / 2) * (R * rad) ** 2;
}

export const centroid = (pts: LL[]): LL => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

const tr = (v: number, d: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtDistance = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${tr(m / 1000, 2)} km`);
export const fmtArea = (m2: number) => (m2 < 10000 ? `${tr(m2, 0)} m²` : `${tr(m2 / 10000, 2)} ha`);

/** [west, south, east, north] of a square of half-side `km` around a point (map view around the search circle). */
export function boxAround(c: LL, km: number): [number, number, number, number] {
  const dLat = km / 111.32, dLon = km / (111.32 * Math.cos(c[1] * Math.PI / 180));
  return [c[0] - dLon, c[1] - dLat, c[0] + dLon, c[1] + dLat];
}
