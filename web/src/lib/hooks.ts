import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { api } from '../api/client';
import { useApp } from '../store/app';
import { f32, f64, scoreOf, u16, u8 } from './score';

export type GridData = {
  id: string; nx: number; ny: number; n: number; cellM: number; bbox: [number, number, number, number]; center: [number, number];
  district: string; corners: Float64Array; inside: Uint8Array; mask: Uint8Array; el: Uint8Array; crit: Float32Array;
  conf: Float32Array; mah: Uint16Array; names: string[]; counts: any; warnings: string[]; available: boolean[]; approx: string[];
  criteria: string[];
};

export function useGrid() {
  const { district, windowRank, cellM, mahSrc, set } = useApp();
  const q = useQuery({
    queryKey: ['grid', district, windowRank, cellM, mahSrc],
    queryFn: () => api('/grid', { body: { district_id: district, window_rank: windowRank, cell_m: cellM, neighbourhood_src: mahSrc } }),
    staleTime: Infinity,
  });
  const data = useMemo<GridData | null>(() => {
    const g = q.data;
    if (!g) return null;
    return { id: g.grid_id, nx: g.nx, ny: g.ny, n: g.nx * g.ny, cellM: g.cell_m, bbox: g.bbox, center: g.center, district: g.district,
      corners: f64(g.corners_b64), inside: u8(g.inside_b64), mask: u8(g.mask_b64), el: u8(g.el_b64), crit: f32(g.crit_b64),
      conf: f32(g.conf_b64), mah: u16(g.neighbourhood_b64), names: g.neighbourhoods.map((m: any) => m.name), counts: g.counts,
      warnings: g.warnings, available: g.available, approx: g.approx, criteria: g.criteria };
  }, [q.data]);
  useEffect(() => { if (data) set({ gridId: data.id }); }, [data?.id]);
  return { ...q, grid: data };
}

export function useGroup() {
  return useQuery({ queryKey: ['group'], queryFn: () => api('/weights/group') });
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
