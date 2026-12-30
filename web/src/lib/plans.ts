/** Saved plans (#121): the analyst's "Planlarım" list and the decision maker's "Planlar" (Gelenler · Kaydettiklerim ·
 *  Karar verdiklerim). Pure helpers, unit tested; the drawer itself is components/PlansDrawer.tsx. */
import { create } from 'zustand';
import { t } from '../i18n';
import { levelWeights } from './levels';
import type { Level, LonLat } from '../store/app';

export type PlanState = 'taslak' | 'gonderildi' | 'onaylandi' | 'geri_gonderildi';
export const STATES: PlanState[] = ['taslak', 'gonderildi', 'onaylandi', 'geri_gonderildi'];
export type Tilt = { mus: number; kur: number; kaz: number };
export type FirstSite = { seq: number; neighbourhood: string | null; type: string; kw: number; score: number | null; basis: 'test' | 'score'; percent: number | null };
/** One plan as GET /plans returns it (only the fields the lists use). */
export type PlanCard = {
  id: number; code: string; district_id?: number | null; district_name?: string | null; center?: LonLat | null; cell_m?: number;
  grid_id?: string | null; created_at?: string | null; weights: number[]; picks: any[]; data_changed?: boolean;
  created_by_alias?: string | null; first_site?: FirstSite | null; tilt?: Tilt; saved?: boolean; seen?: boolean; my_note?: string | null;
  yer_sec?: { cell_id: string; cell: number; mahalle: string; radius_m: number; count: number; levels: Record<string, Level> | null } | null;
  review?: { state?: PlanState; note?: string | null; reason?: string | null; at?: string | null };
};
export type Tab = 'gelen' | 'kayit' | 'karar';

/** The drawer is opened from the top bar and from "Planlarıma dön" on the yellow strip; it is not kept in the store. */
export const usePlansDrawer = create<{ open: boolean; set: (open: boolean) => void }>(set => ({ open: false, set: open => set({ open }) }));

export const stateOf = (p: PlanCard): PlanState => p.review?.state ?? 'taslak';
/** "27.12 20:43" from the timestamp the API gives. */
export const when = (d?: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)} ${d.slice(11, 16)}` : '');
export const radiusText = (m: number) => (m >= 1000 ? `${(m / 1000).toLocaleString('tr-TR')} km` : `${m} m`);

/** The plan a decision maker sees when nothing was opened: the one sent last. */
export function latestSent<T extends { review?: { at?: string | null; state?: string } }>(list: T[]): T | undefined {
  const sent = list.filter(p => p.review?.at && p.review?.state && p.review.state !== 'taslak');
  return sent.sort((a, b) => String(b.review!.at).localeCompare(String(a.review!.at)))[0];
}

/** Which plan Gerekçe kartı and Güven ve onay show. Analyst: a saved plan opened from Planlarım comes before the
 *  plan of the Yer seç work; decision maker: the plan opened from the bell or from Planlar, else the one sent last. */
export function pickPlan<T extends PlanCard>(list: T[], o: { role: string | null; planId: number | null; viewPlanId: number | null; karPlanId: number | null }): T | undefined {
  const ys = list.filter(p => p.yer_sec);
  if (o.role === 'karar') return ys.find(p => p.id === o.karPlanId) ?? latestSent(ys) ?? ys[0];
  return ys.find(p => p.id === o.viewPlanId) ?? ys.find(p => p.id === o.planId) ?? ys[0];
}

export function stateCounts(list: PlanCard[]): Record<PlanState, number> {
  const out: Record<PlanState, number> = { taslak: 0, gonderildi: 0, onaylandi: 0, geri_gonderildi: 0 };
  for (const p of list) out[stateOf(p)]++;
  return out;
}

/** Decision maker: Gelenler = sent and not decided, Kaydettiklerim = ★, Karar verdiklerim = approved or sent back. */
export const inTab = (p: PlanCard, tab: Tab) => (tab === 'gelen' ? stateOf(p) === 'gonderildi' : tab === 'kayit' ? !!p.saved
  : stateOf(p) === 'onaylandi' || stateOf(p) === 'geri_gonderildi');
/** "Yeni": waiting for a decision and not opened by this user yet. */
export const isNew = (p: PlanCard) => stateOf(p) === 'gonderildi' && !p.seen;
export const newCount = (list: PlanCard[]) => list.filter(isNew).length;

// the shares of the balanced start (every criterion Orta): 3, 2 and 2 of the 7 criteria
const BALANCED: Tilt = { mus: 3 / 7, kur: 2 / 7, kaz: 2 / 7 };
/** "Kazanç ağırlıklı" when one group weighs clearly more than in the balanced start, else "Dengeli". */
export function tiltText(tilt: Tilt | undefined): string {
  if (!tilt) return '';
  const top = (['mus', 'kur', 'kaz'] as const).map(k => ({ k, d: tilt[k] - BALANCED[k] })).sort((a, b) => b.d - a.d)[0];
  return top.d > 0.05 ? t('pl.tilt.heavy', { g: t('imp.g.' + top.k) }) : t('pl.tilt.even');
}

/** "Öneri 1 · Aydınlar Mah." and what follows the charger type: "puan 65" or "testlerde %58". */
export function firstText(f: FirstSite): { head: string; tail: string } {
  const head = t('pl.first.head', { r: f.seq }) + (f.neighbourhood ? ' · ' + f.neighbourhood : '');
  const tail = f.basis === 'test' && f.percent != null ? t('pl.first.test', { p: f.percent }) : f.score != null ? t('pl.first.score', { s: Math.round(f.score) }) : '';
  return { head, tail };
}

/** "Aç" in Planlarım: only which plan is looked at changes; the Yer seç work (ys, weights, window) is left alone. */
export const openSaved = (id: number) => ({ viewPlanId: id, selSeq: 0 });

const same = (a?: LonLat | null, b?: LonLat | null) => !!a && !!b && Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
/** "Yer seç'te bu ayarlarla aç": the saved window, cell, radius, count and importance go back to Yer seç, where
 *  saving makes a new plan. `areas` = GET /areas (to name the window; without it the saved centre is used). */
export function yerSecPatch(p: PlanCard, areas?: any[]) {
  const ys = p.yer_sec!;
  const wins: any[] = areas?.[p.district_id ?? -1]?.windows ?? [];
  const rank = wins.findIndex(w => same(w.center, p.center));
  const levels = ys.levels ?? null;
  return {
    district: p.district_id ?? 0, cellM: p.cell_m ?? 100,
    ...(rank >= 0 ? { windowRank: rank, center: null } : { center: p.center ?? null }),
    ys: { cell: ys.cell, cellId: ys.cell_id, mahalle: ys.mahalle, radius: ys.radius_m, count: ys.count, levels, gridId: p.grid_id ?? null },
    weights: levels ? levelWeights(levels) : p.weights, weightSrc: (levels ? 'levels' : 'slider') as 'levels' | 'slider',
    planId: null, viewPlanId: null, selSeq: 0, locks: [], bans: [],
  };
}
