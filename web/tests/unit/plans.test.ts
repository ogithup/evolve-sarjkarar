// Saved plans (#121): which plan the screens show, the lists of the two roles and "Yer seç'te bu ayarlarla aç".
import { describe, expect, it } from 'vitest';
import { levelWeights } from '../../src/lib/levels';
import { firstText, inTab, isNew, newCount, openSaved, pickPlan, radiusText, stateCounts, tiltText, when, yerSecPatch, type PlanCard } from '../../src/lib/plans';

const YS = { cell_id: 'BK-45', cell: 2878, mahalle: 'Aydınlar Mah.', radius_m: 1000, count: 5, levels: null };
const plan = (id: number, over: Partial<PlanCard> = {}): PlanCard => ({ id, code: 'P-0' + id, weights: [1, 1, 1, 1, 1, 1, 1].map(x => x / 7), picks: [], yer_sec: YS, ...over });
const sent = (at: string, seen = false): Partial<PlanCard> => ({ review: { state: 'gonderildi', at }, seen });

describe('saved plans', () => {
  it('the analyst sees the opened saved plan first, then the Yer seç plan, then the newest', () => {
    const list = [plan(3), plan(2), plan(1), plan(9, { yer_sec: null })];
    const o = { role: 'analist', planId: null, viewPlanId: null, karPlanId: null };
    expect(pickPlan(list, o)!.id).toBe(3);
    expect(pickPlan(list, { ...o, planId: 2 })!.id).toBe(2);
    expect(pickPlan(list, { ...o, planId: 2, viewPlanId: 1 })!.id).toBe(1);
    expect(pickPlan(list, { ...o, viewPlanId: 9 })!.id).toBe(3);          // an old-shape plan cannot be opened on these screens
    expect(pickPlan([], o)).toBeUndefined();
  });
  it('the decision maker sees the plan they opened, else the one sent last', () => {
    const list = [plan(3), plan(2, sent('2026-12-27T20:44:00')), plan(1, sent('2026-12-27T20:10:00'))];
    const o = { role: 'karar', planId: null, viewPlanId: 3, karPlanId: null };
    expect(pickPlan(list, o)!.id).toBe(2);
    expect(pickPlan(list, { ...o, karPlanId: 1 })!.id).toBe(1);
  });
  it('opening a saved plan does not change the Yer seç state', () => {
    expect(openSaved(4)).toEqual({ viewPlanId: 4, selSeq: 0 });
    expect(Object.keys(openSaved(4))).not.toContain('ys');
    expect(Object.keys(openSaved(4))).not.toContain('planId');
  });
  it('"Yer seç\'te bu ayarlarla aç" loads the saved cell, radius, count and importance', () => {
    const levels = { trafik: 'cok', nufus: 'cok', market: 'orta', anayol: 'orta', rakip: 'orta', arsa: 'az', elektrik: 'az' } as const;
    const p = plan(2, { district_id: 6, center: [32.80083, 39.89417], cell_m: 100, grid_id: 'g1', yer_sec: { ...YS, radius_m: 2000, count: 8, levels } });
    const areas: any[] = []; areas[6] = { windows: [{ center: [32.85083, 39.90167] }, { center: [32.80083, 39.89417] }] };
    const patch = yerSecPatch(p, areas);
    expect(patch).toMatchObject({ district: 6, cellM: 100, windowRank: 1, center: null, planId: null, viewPlanId: null, weightSrc: 'levels' });
    expect(patch.ys).toEqual({ cell: 2878, cellId: 'BK-45', mahalle: 'Aydınlar Mah.', radius: 2000, count: 8, levels, gridId: 'g1' });
    expect(patch.weights).toEqual(levelWeights(levels));
    // a window that is not in the list keeps its own centre; no levels = the stored weights as sliders
    const own = yerSecPatch(plan(3, { district_id: 6, center: [32.7, 39.8], weights: [0.4, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1] }), areas);
    expect(own).toMatchObject({ center: [32.7, 39.8], weightSrc: 'slider', weights: [0.4, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1] });
    expect('windowRank' in own).toBe(false);
  });
  it('counts by state and sorts the decision maker\'s three tabs', () => {
    const list = [plan(1), plan(2, sent('a')), plan(3, { ...sent('b', true), saved: true }), plan(4, { review: { state: 'onaylandi' }, saved: true }),
      plan(5, { review: { state: 'geri_gonderildi' } })];
    expect(stateCounts(list)).toEqual({ taslak: 1, gonderildi: 2, onaylandi: 1, geri_gonderildi: 1 });
    const ids = (tab: 'gelen' | 'kayit' | 'karar') => list.filter(p => inTab(p, tab)).map(p => p.id);
    expect(ids('gelen')).toEqual([2, 3]);
    expect(ids('kayit')).toEqual([3, 4]);                                  // ★ stays after the decision
    expect(ids('karar')).toEqual([4, 5]);
    expect(list.filter(isNew).map(p => p.id)).toEqual([2]);                // "Yeni" goes with the first open
    expect(newCount(list)).toBe(1);
  });
  it('names the importance tilt against the balanced start', () => {
    expect(tiltText({ mus: 3 / 7, kur: 2 / 7, kaz: 2 / 7 })).toBe('Dengeli');
    expect(tiltText({ mus: 0.273, kur: 0.182, kaz: 0.545 })).toBe('Kazanç ağırlıklı');
    expect(tiltText({ mus: 0.571, kur: 0.214, kaz: 0.214 })).toBe('Müşteri ağırlıklı');
    expect(tiltText(undefined)).toBe('');
  });
  it('writes the card lines', () => {
    const f = { seq: 1, neighbourhood: 'Aydınlar Mah.', type: 'DC', kw: 120, score: 65.4, basis: 'score' as const, percent: null };
    expect(firstText(f)).toEqual({ head: 'Öneri 1 · Aydınlar Mah.', tail: 'puan 65' });
    expect(firstText({ ...f, basis: 'test', percent: 58 }).tail).toBe('testlerde %58');
    expect(radiusText(500)).toBe('500 m');
    expect(radiusText(2000)).toBe('2 km');
    expect(when('2026-12-27T20:43:11+00:00')).toBe('27.12 20:43');
    expect(when(null)).toBe('');
  });
});
