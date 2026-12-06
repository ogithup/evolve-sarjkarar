import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scoreOf, topSpaced } from '../../src/lib/score';

const fx = JSON.parse(readFileSync(new URL('../../../api/tests/fixtures/cankaya_w1_100m.json', import.meta.url), 'utf8'));

describe('best cells with a minimum distance (demo TOP5)', () => {
  const s = scoreOf(Float32Array.from(fx.crit.flat()), fx.weights, Uint8Array.from(fx.el));

  it("gives the demo's five best cells for Çankaya window 1", () => {
    expect(topSpaced(s, 5, fx.nx, fx.cell_m / 1000, fx.plan.dmin)).toEqual(fx.top5);
  });

  it('keeps every pair at least d_min apart', () => {
    const t = topSpaced(s, 5, fx.nx, 0.1, 1);
    for (let a = 0; a < t.length; a++) for (let b = a + 1; b < t.length; b++) {
      const dx = (t[a] % fx.nx) - (t[b] % fx.nx), dy = Math.floor(t[a] / fx.nx) - Math.floor(t[b] / fx.nx);
      expect(Math.hypot(dx, dy) * 0.1).toBeGreaterThanOrEqual(0.999);
    }
  });

  it('returns fewer cells when the grid has no room left', () => {
    const tiny = Float32Array.from([5, 4, 3, -1]);   // 2 x 2 cells of 100 m: everything is within 1 km of the first pick
    expect(topSpaced(tiny, 3, 2, 0.1, 1)).toEqual([0]);
  });

  it('skips cells without a score', () => {
    const row = Float32Array.from([-1, 2, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 7]);   // one row of 13 cells, 1.1 km between the two scored ones
    expect(topSpaced(row, 2, 13, 0.1, 1)).toEqual([12, 1]);
  });
});
