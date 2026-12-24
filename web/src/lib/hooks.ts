import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { keepsGrid } from './area';
import { criteriaLook } from './criteria';
import { useApp } from '../store/app';
import { f32, f64, scoreOf, u16, u8 } from './score';
import { startWeights } from './weights';

export type GridData = {
  id: string; nx: number; ny: number; n: number; cellM: number; bbox: [number, number, number, number]; center: [number, number];
  district: string; corners: Float64Array; inside: Uint8Array; mask: Uint8Array; el: Uint8Array; crit: Float32Array;
  conf: Float32Array; demand?: Float32Array; mah: Uint16Array; names: string[]; counts: any; warnings: string[]; available: boolean[];
  approx: string[]; criteria: string[];
};

export function decodeGrid(g: any): GridData | null {
  if (!g) return null;
  return { id: g.grid_id, nx: g.nx, ny: g.ny, n: g.nx * g.ny, cellM: g.cell_m, bbox: g.bbox, center: g.center, district: g.district,
    corners: f64(g.corners_b64), inside: u8(g.inside_b64), mask: u8(g.mask_b64), el: u8(g.el_b64), crit: f32(g.crit_b64),
    conf: f32(g.conf_b64), demand: g.demand_b64 ? f32(g.demand_b64) : undefined, mah: u16(g.neighbourhood_b64),
    names: g.neighbourhoods.map((m: any) => m.name), counts: g.counts,
    warnings: g.warnings, available: g.available, approx: g.approx, criteria: g.criteria };
}

/** The grid a saved plan was made on (its own district, window centre and cell size), not the one the
 *  other screens are on now: the reason card and Güven draw the plan where it was made (#76). */
export function usePlanGrid(plan: any) {
  const q = useQuery({
    queryKey: ['plangrid', plan?.id],
    queryFn: () => api('/grid', { body: { district_id: plan.district_id, center: plan.center, cell_m: plan.cell_m, plan_id: plan.id } }),
    enabled: !!plan?.center, staleTime: Infinity,
  });
  const grid = useMemo(() => decodeGrid(q.data), [q.data]);
  return { ...q, grid };
}

/** The newest plan saved from the Yer seç screen, or the one chosen in this session. */
/** The plan the analyst sent last ("Onaya gönder"): what the decision maker opens first (24 Dec). */
export function latestSent(list: any[]): any | undefined {
  const sent = list.filter(p => p.review?.at && p.review?.state && p.review.state !== 'taslak');
  return sent.sort((a, b) => String(b.review.at).localeCompare(String(a.review.at)))[0];
}

export function useYerSecPlan() {
  const planId = useApp(s => s.planId), karPlanId = useApp(s => s.karPlanId), role = useApp(s => s.role);
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api('/plans') });
  const list = (plans.data || []).filter((p: any) => p.yer_sec);
  const pick = role === 'karar' ? (list.find((p: any) => p.id === karPlanId) ?? latestSent(list) ?? list[0])
    : (list.find((p: any) => p.id === planId) ?? list[0]);
  const plan = useQuery({ queryKey: ['plan', pick?.id], queryFn: () => api('/plans/' + pick.id), enabled: !!pick });
  return { plans, plan: plan.data ?? null, isLoading: plans.isLoading || plan.isLoading, error: plans.error || plan.error };
}

export function useGrid() {
  const { district, windowRank, cellM, mahSrc, center, ignored, set } = useApp();
  // the ignore list is part of the grid (#90): marking a station makes a new one
  const key = ['grid', district, windowRank, cellM, mahSrc, center?.join(',') ?? '', ignored.join(',')];
  const q = useQuery({
    queryKey: key,
    placeholderData: (prev: any, q) => (q && keepsGrid(q.queryKey, key) ? prev : undefined),
    queryFn: () => api('/grid', { body: { district_id: district, window_rank: windowRank, cell_m: cellM, neighbourhood_src: mahSrc, ...(center ? { center } : {}) } }),
    staleTime: Infinity,
  });
  const data = useMemo(() => decodeGrid(q.data), [q.data]);
  useEffect(() => { if (data) set({ gridId: data.id }); }, [data?.id]);
  return { ...q, grid: data };
}

/** Criterion colours, units and topics from the API, with the built-in values until it answers. */
export function useCriteria() {
  const q = useQuery({ queryKey: ['critmeta'], queryFn: () => api('/criteria/meta'), staleTime: Infinity });
  const look = useMemo(() => criteriaLook(q.data), [q.data]);
  return { ...look, meta: q.data };
}

export function useGroup(enabled = true) {
  return useQuery({ queryKey: ['group'], queryFn: () => api('/weights/group'), enabled });
}

/** Every screen starts with the experts' group weights, as in the demo, not only after the weights
 *  screen has been opened (lib/weights.ts). It happens once per login, so weights that a screen sets
 *  later are not replaced, and not at all when the page was opened through a share link, whose plan
 *  brings its own weights. Roles without access to the group weights are left alone. */
export function useStartWeights() {
  const token = useApp(s => s.token);
  const role = useApp(s => s.role);
  const src = useApp(s => s.weightSrc);
  const weights = useApp(s => s.weights);
  const set = useApp(s => s.set);
  const g = useGroup(!!token && !!role && ['analist', 'karar'].includes(role));
  const viaShare = useRef(location.hash.startsWith('#share/'));
  const startedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!token || !g.data || startedFor.current === token) return;
    startedFor.current = token;
    const w = startWeights(src, weights, g.data.weights, viaShare.current);
    if (w) set({ weights: w });
  }, [g.data, token]);
}

/** Effective weights in the browser: missing layers get 0, the rest renormalised (ONFR-07). */
export function effective(w: number[], available?: boolean[]) {
  if (!available || available.every(Boolean)) return w;
  const o = w.map((x, k) => (available[k] ? x : 0));
  const s = o.reduce((a, b) => a + b, 0) || 1;
  return o.map(x => x / s);
}

export function useScores(grid: GridData | null) {
  const w = useApp(s => s.weights);
  return useMemo(() => {
    if (!grid) return { sc: null as Float32Array | null, ms: 0 };
    const t0 = performance.now();
    const sc = scoreOf(grid.crit, effective(w, grid.available), grid.el);
    return { sc, ms: performance.now() - t0 };
  }, [grid, w.join(',')]);
}

export function usePreview(grid: GridData | null) {
  const s = useApp();
  return useQuery({
    queryKey: ['preview', grid?.id, s.weights.join(','), s.k, s.dmin, s.alpha, JSON.stringify(s.locks), JSON.stringify(s.bans), s.phased, s.power],
    queryFn: () => api('/plans/preview', { body: { grid_id: grid!.id, weights: effective(s.weights, grid!.available), k: s.k, d_min: s.dmin, alpha: s.alpha,
      locks: s.locks, bans: s.bans, phased: s.phased, power_idx: s.power } }),
    enabled: !!grid, placeholderData: (prev: any) => prev,
  });
}

export function useJob(id: string | null | undefined) {
  return useQuery({
    queryKey: ['job', id], queryFn: () => api('/jobs/' + id), enabled: !!id,
    refetchInterval: (q) => (q.state.data && ['done', 'failed', 'cancelled'].includes(q.state.data.status) ? false : 700),
  });
}

export function useCancel() {
  return useMutation({ mutationFn: (id: string) => api('/jobs/' + id, { method: 'DELETE' }) });
}

export function cellLonLat(g: GridData, i: number): [number, number] {
  const W = g.nx + 1, ix = i % g.nx, iy = Math.floor(i / g.nx);
  const p = (x: number, y: number) => [g.corners[2 * (y * W + x)], g.corners[2 * (y * W + x) + 1]];
  const a = p(ix, iy), b = p(ix + 1, iy + 1);
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

export function cellName(i: number, nx: number) {
  let x = i % nx, s = '';
  do { s = String.fromCharCode(65 + (x % 26)) + s; x = Math.floor(x / 26) - 1; } while (x >= 0);
  return s + '-' + String(Math.floor(i / nx) + 1).padStart(2, '0');
}

/** Index of the cell whose centre is nearest to a lon/lat (window cells are a few thousand, so a scan is fine). */
export function cellOf(g: GridData, ll: [number, number]): number {
  let best = -1, bd = Infinity;
  for (let i = 0; i < g.n; i++) {
    const c = cellLonLat(g, i), d = (c[0] - ll[0]) ** 2 + (c[1] - ll[1]) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** A number that counts up to its new value, as the summary boxes of the demo do (no motion when the user asks for less). */
export function useTween(v: number, ms = 450): number {
  const [x, setX] = useState(v);
  const from = useRef(v);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setX(v); from.current = v; return; }
    const a = from.current, t0 = performance.now();
    let raf = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); const cur = a + (v - a) * (1 - (1 - k) ** 3); setX(cur); from.current = cur; if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [v]);
  return x;
}

/** Scores with given weights (a saved plan's own weights, not the ones the screens are on now). */
export function useScoresFor(grid: GridData | null, w: number[] | undefined) {
  return useMemo(() => (grid && w ? scoreOf(grid.crit, effective(w, grid.available), grid.el) : null), [grid, w?.join(',')]);
}
