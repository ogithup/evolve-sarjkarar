import { describe, expect, it } from 'vitest';
import fx from '../fixtures/demo_money_rank2.json';
import { evaluate, fillAll, fromDict, thresholds, topDriver } from '../../src/demo/finance';

// The money calculation runs in the single-file demo in the browser: it must give what the server gave
// (fixture = answers of POST /finance/evaluate-batch and /finance/thresholds for one suggestion).
const item: any = (fx as any).item, th: any = (fx as any).thresholds;
const inp = fromDict(item.used_inputs);

describe('demo money calculation equals the server', () => {
  it('payback, net, capex and IRR', () => {
    const r = evaluate(inp, item.kw);
    for (const k of ['capex_tl', 'annual_kwh', 'revenue_tl', 'rent_year_tl', 'net_year_tl', 'payback_years', 'irr', 'npv_tl']) {
      expect(r[k], k).toBeCloseTo(item.result[k], 6);
    }
    expect(r.status).toBe(item.result.status);
  });
  it('the input that moves payback most', () => {
    const d = topDriver(inp, item.kw)!;
    expect(d.input).toBe(item.top_driver.input);
    expect(d.move).toBeCloseTo(item.top_driver.move, 6);
  });
  it('how much is enough, for 5 and 3 years', () => {
    const mine = thresholds(inp, item.kw, [5, 3]);
    expect(Object.keys(mine).sort()).toEqual(Object.keys(th.thresholds).sort());
    for (const [k, byYear] of Object.entries<any>(th.thresholds)) for (const [y, t] of Object.entries<any>(byYear)) {
      expect(mine[k][y].kind, k + ' ' + y).toBe(t.kind);
      if (t.value != null) expect(mine[k][y].value, k + ' ' + y).toBeCloseTo(t.value, 6);
    }
  });
  it('the "5 yıl" / "3 yıl" fill reaches exactly the target', () => {
    for (const y of [5, 3]) {
      const f = fillAll(inp, item.kw, y)!;
      expect(evaluate({ ...inp, ...f }, item.kw).payback_years).toBeCloseTo(y, 2);
    }
  });
  it('a missing value leaves the answer empty instead of guessing', () => {
    const r = evaluate({ ...inp, tariff_tl_per_kwh: null }, item.kw);
    expect(r.payback_years).toBeNull();
    expect(r.missing.revenue).toContain('tariff_tl_per_kwh');
  });
});
