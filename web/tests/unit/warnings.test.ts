// Pin warning marks (draft 24 Dec): money / robustness rules in the browser, sentences, corner, filter.
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS as L, cornerOf, markOf, passes, pinName, warnSentence, withMoney, withTrust, worstOf, type Warn } from '../../src/lib/warnings';

const grid: Warn = { level: 'r', code: 'grid_far', value: 3021 };
const edge: Warn = { level: 'o', code: 'edge', value: 42 };

describe('pin warnings', () => {
  it('money uses the same limits as the payback colours: > 9 dikkat, > 12 or never ciddi', () => {
    expect(withMoney([], { payback_years: 8.9, net_year_tl: 1 }, L)).toEqual([]);
    expect(withMoney([], { payback_years: 10.2, net_year_tl: 1 }, L).map(w => w.level)).toEqual(['o']);
    expect(withMoney([edge], { payback_years: 13, net_year_tl: 1 }, L).map(w => w.code)).toEqual(['payback_long', 'edge']);
    expect(withMoney([], { payback_years: null, net_year_tl: -5 }, L)[0].code).toBe('never');
    expect(withMoney([], { payback_years: null, net_year_tl: null }, L)).toEqual([]);   // missing input: no rule
    expect(withMoney([], null, L)).toEqual([]);
  });
  it('only "tartışmalı" adds a robustness warning', () => {
    expect(withTrust([], 'orta')).toEqual([]);
    expect(withTrust([], 'tartismali', 0.4)).toEqual([{ level: 'o', code: 'debated', value: 0.4 }]);
  });
  it('the mark shows the worst level and always a !', () => {
    expect(markOf([])).toBeUndefined();
    expect(markOf([edge])).toMatchObject({ level: 'o', text: '!' });
    expect(markOf([grid, edge])).toMatchObject({ level: 'r', text: '!' });       // never a count: a round number is a suggestion
    expect(markOf([grid, edge, edge])!.text).toBe('!');
    expect(markOf([edge])!.tip.startsWith('Dikkat: ')).toBe(true);
    expect(markOf([grid, edge])!.tip.startsWith('Ciddi: ')).toBe(true);
    expect(worstOf([edge, grid])).toBe('r');
  });
  it('sentences and screen-reader names', () => {
    expect(warnSentence(grid, L)).toContain('3.021 m');
    expect(warnSentence({ level: 'o', code: 'edge', value: 42 }, L)).toContain('40–44');
    expect(pinName(1, [grid])).toBe('Öneri 1, ciddi uyarı: trafo 3.021 m');
    expect(pinName(2, [])).toBe('Öneri 2, bilinen sorun yok');
  });
  it('the mark moves to the corner away from the nearest pin', () => {
    expect(cornerOf([32.85, 39.9], [])).toBe('ne');
    expect(cornerOf([32.85, 39.9], [[32.851, 39.901]])).toBe('sw');
    expect(cornerOf([32.85, 39.9], [[32.849, 39.899], [33, 40]])).toBe('ne');
    expect(cornerOf([32.85, 39.9], [[32.851, 39.899]])).toBe('nw');
  });
  it('filter', () => {
    expect(passes('all', [grid])).toBe(true);
    expect(passes('r', [edge])).toBe(false);
    expect(passes('ok', [])).toBe(true);
    expect(passes('o', [edge])).toBe(true);
  });
});
