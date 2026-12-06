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
