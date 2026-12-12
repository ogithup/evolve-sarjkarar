import { CRIT_COLOR } from './criteria';
// Cell layers of the data screen: the seven criteria, the data confidence and the demand, each as
// one value per cell in 0..1 (−1 = no value), ready for MapView (valueMax = 1).

export type CellGrid = { n: number; inside: Uint8Array; crit: Float32Array; conf: Float32Array; demand?: Float32Array };

export const NK = 7;

/** A 0..1 layer that the server gives for every cell, shown only on the eligible ones (−1 elsewhere). */
export function onlyEligible(v: Float32Array, el: Uint8Array): Float32Array {
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = el[i] ? v[i] : -1;
  return out;
}

/** key: 'k0'..'k6' = criterion in the fixed order of config criteria, 'conf' = data confidence, 'demand' = demand. */
export function cellValues(g: CellGrid, key: string): Float32Array | null {
  const out = new Float32Array(g.n);
  const m = /^k(\d)$/.exec(key);
  if (m) {
    const k = +m[1];
    if (k >= NK) return null;
    for (let i = 0; i < g.n; i++) out[i] = g.inside[i] ? g.crit[k * g.n + i] : -1;
    return out;
  }
  if (key === 'conf') {
    for (let i = 0; i < g.n; i++) out[i] = g.inside[i] ? g.conf[i] : -1;
    return out;
  }
  if (key === 'demand') {
    if (!g.demand) return null;
    let max = 0;
    for (let i = 0; i < g.n; i++) if (g.inside[i] && g.demand[i] > max) max = g.demand[i];
    for (let i = 0; i < g.n; i++) out[i] = g.inside[i] ? (max > 0 ? g.demand[i] / max : 0) : -1;
    return out;
  }
  return null;
}

/** Pearson correlation of two criteria over the eligible cells: the demo warns of double counting from 0.70 on. */
export function critCorr(crit: Float32Array, n: number, el: Uint8Array, a: number, b: number): number {
  let m = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let i = 0; i < n; i++) {
    if (!el[i]) continue;
    const x = crit[a * n + i], y = crit[b * n + i];
    m++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y;
  }
  if (m < 3) return 0;
  const cov = sab - sa * sb / m, va = saa - sa * sa / m, vb = sbb - sb * sb / m;
  return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0;
}

export const CRITERION_COLOR_MAP: Record<string, string> = {
  k0: CRIT_COLOR.trafik,
  k1: CRIT_COLOR.nufus,
  k2: CRIT_COLOR.market,
  k3: CRIT_COLOR.anayol,
  k4: CRIT_COLOR.elektrik,
  k5: CRIT_COLOR.rakip,
  k6: CRIT_COLOR.arsa,
  nf: "#166534",
  demand: "#059669",
};

export const CRITERION_UNIT_MAP: Record<string, string> = {
  k0: "puan (0-1)",
  k1: "puan (0-1)",
  k2: "puan (0-1)",
  k3: "puan (0-1)",
  k4: "puan (0-1)",
  k5: "puan (0-1)",
  k6: "puan (0-1)",
  nf: "güven (0-1)",
  demand: "talep (0-1)",
};

export function isValidCellValue(v: number): boolean {
  return Number.isFinite(v) && v >= 0;
}

export function sanitizeCellArray(arr: Float32Array): Float32Array {
  const out = new Float32Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    out[i] = isValidCellValue(arr[i]) ? arr[i] : -1;
  }
  return out;
}

export function prepareLayerGridData(criterionKey: string, rawValues: Float32Array) {
  const values = sanitizeCellArray(rawValues);
  let min = Infinity;
  let max = -Infinity;
  let validCount = 0;

  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (isValidCellValue(v)) {
      validCount++;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }

  return {
    color: CRITERION_COLOR_MAP[criterionKey] ?? "#16a34a",
    unit: CRITERION_UNIT_MAP[criterionKey] ?? "puan (0-1)",
    gridScaleLabel: "1 kare = 100 m × 100 m = 1 ha",
    values,
    stats: {
      validCount,
      min: validCount > 0 ? min : null,
      max: validCount > 0 ? max : null,
    },
  };
}

export function formatGridStatsLabel(stats: {
  validCount: number;
  min: number | null;
  max: number | null;
}, unit: string): string {
  if (!stats.validCount || stats.min === null || stats.max === null) {
    return `Geçerli hücre: 0 (${unit})`;
  }
  return `Min: ${stats.min.toFixed(2)} · Maks: ${stats.max.toFixed(2)} ${unit} (${stats.validCount} hücre)`;
}
