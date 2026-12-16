import { describe, expect, it } from 'vitest';
import { CRITERIA } from '../../src/lib/criteria';
import { surveyShares } from '../../src/lib/survey';

describe('survey shares beside expert weights (ONB-03)', () => {
  it('is null while nobody answered, so the chart says "veri aranıyor"', () => {
    expect(surveyShares(undefined)).toBeNull();
    expect(surveyShares(CRITERIA.map(key => ({ key, count: 0 })))).toBeNull();
  });
  it('sums to 1 and follows the criteria order, not the API order', () => {
    const rows = [{ key: 'market', count: 3 }, { key: 'nufus', count: 1 }];
    const s = surveyShares(rows)!;
    expect(s).toHaveLength(CRITERIA.length);
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(s[CRITERIA.indexOf('market')]).toBeCloseTo(0.75);
    expect(s[CRITERIA.indexOf('trafik')]).toBe(0);
  });
  it('ignores negative or broken counts', () => {
    const s = surveyShares([{ key: 'rakip', count: -4 }, { key: 'arsa', count: NaN as any }, { key: 'anayol', count: 2 }])!;
    expect(s[CRITERIA.indexOf('anayol')]).toBe(1);
  });
});
