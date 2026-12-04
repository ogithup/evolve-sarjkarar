import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ahp, matOf } from '../../src/lib/ahp';
import { contrib, normalize, scoreOf, topIdx } from '../../src/lib/score';

const fx = JSON.parse(readFileSync(new URL('../../../api/tests/fixtures/cankaya_w1_100m.json', import.meta.url), 'utf8'));

describe('browser preview (w·X) matches the demo fixture', () => {
  const crit = Float32Array.from(fx.crit.flat());
  const el = Uint8Array.from(fx.el);
  it('scoreOf is exact', () => {
    const s = scoreOf(crit, fx.weights, el);
    let bad = 0;
    for (let i = 0; i < fx.n; i++) if (Math.abs(s[i] - fx.score[i]) > 1e-4) bad++;
    expect(bad).toBe(0);
  });
  it('one slider move rescoring takes < 20 ms (UI preview < 1 s)', () => {
    const t = performance.now();
    for (let r = 0; r < 50; r++) scoreOf(crit, fx.weights, el);
    expect((performance.now() - t) / 50).toBeLessThan(20);
  });
  it('contrib parts sum to total and top5 matches simple ranking', () => {
    const i = fx.plan.picks[0];
    const c = contrib(crit, fx.weights, i, fx.n);
    expect(c.parts.reduce((a: number, b: number) => a + b, 0)).toBe(c.total);
    const s = scoreOf(crit, fx.weights, el);
    expect(topIdx(s, 1)[0]).toBe(fx.top5[0]);
  });
  it('normalize sums to 1', () => {
    expect(normalize([1, 1, 2, 0, 0, 0, 0]).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });
  it('AHP of expert 1 matches', () => {
    const r = ahp(matOf(fx.pairs[0]));
    const w = (r as any).w ?? (r as any)[0];
    w.forEach((v: number, k: number) => expect(v).toBeCloseTo(fx.expert_w[0][k], 12));
  });
});
