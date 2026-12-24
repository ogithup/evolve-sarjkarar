// "Neden burası?" (24 Dec): the sentence follows the current weights; the 'u' trafo level is told apart and shared once.
import { describe, expect, it } from 'vitest';
import { whyHere } from '../../src/lib/sentences';
import { commonWarn, markOf, passes, warnSentence, worstOf, DEFAULT_LIMITS as L, type Warn } from '../../src/lib/warnings';
import { CRITERIA } from '../../src/lib/criteria';

// one cell (n = 1): trafik 0.9, nufus 0.2, market 0.8, anayol 0.5, elektrik 0.1, rakip 0.6, arsa 0.5
const crit = new Float32Array([0.9, 0.2, 0.8, 0.5, 0.1, 0.6, 0.5]);
const even = CRITERIA.map(() => 1 / 7);
const lv = (o: Record<string, string>) => Object.fromEntries(CRITERIA.map(k => [k, o[k] ?? 'orta'])) as any;

describe('whyHere', () => {
  it('names the two criteria that bring the most points and the weakest one', () => {
    const y = whyHere(crit, even, 0, 1, lv({}));
    expect(y.why).toMatch(/^Trafik ve market/);
    expect(y.weak).toMatch(/trafoya yakınlık/);
    expect(y.weak).toMatch(/orta önem/);
  });
  it('changes with the weights: nüfus on Çok moves to the front and the sentence says so', () => {
    const w = CRITERIA.map(k => (k === 'nufus' ? 0.7 : 0.05));
    const y = whyHere(new Float32Array([0.9, 0.8, 0.8, 0.5, 0.1, 0.6, 0.5]), w, 0, 1, lv({ nufus: 'cok' }));
    expect(y.why).toMatch(/^Nüfus/);
    expect(y.why).toMatch(/Çok önem verdiğin nüfus/);
  });
  it('a weak side the user put on Az is told as small', () => {
    const w = CRITERIA.map(k => (k === 'elektrik' ? 0.04 : 0.16));
    const y = whyHere(crit, w, 0, 1, lv({ elektrik: 'az' }));
    expect(y.weak ?? '').toMatch(/az önem/);
  });
  it('skips criteria without data', () => {
    const avail = CRITERIA.map(k => k !== 'trafik');
    expect(whyHere(crit, even, 0, 1, null, avail).why).not.toMatch(/Trafik/);
  });
});

describe("trafo 'u' level", () => {
  const u: Warn = { level: 'u', code: 'grid_far', value: 2400 };
  const o: Warn = { level: 'o', code: 'rival_near', value: 300 };
  it('is not counted as a warning on pins or filters', () => {
    expect(worstOf([u])).toBeNull();
    expect(markOf([u])).toBeUndefined();
    expect(passes('ok', [u])).toBe(true);
    expect(worstOf([u, o])).toBe('o');
  });
  it('says the map has no trafo, not that there is none', () => {
    expect(warnSentence(u, L)).toMatch(/haritada \(OSM\) kayıtlı trafo yok/);
    expect(warnSentence(u, L)).toMatch(/Başkent EDAŞ/);
  });
  it('commonWarn finds the u warning every suggestion shares', () => {
    expect(commonWarn([[u, o], [u]])).toMatchObject({ code: 'grid_far', level: 'u' });
    expect(commonWarn([[u], [o]])).toBeNull();
    expect(commonWarn([[u]])).toBeNull();
  });
});
