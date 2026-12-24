// Güven ve onay (draft 24 Dec): nine checks, decision sentence, approve rule.
import { describe, expect, it } from 'vitest';
import { approveRule, buildChecks, decisionSentence, KEYS } from '../../src/lib/guvenonay';
import { DEFAULT_LIMITS } from '../../src/lib/warnings';

const ck = { hard_rules: { slope_ok: true, not_excluded: true, spacing_ok: true, spacing_min_m: 300 },
  operator_checks: [{ key: 'grid', text: 'en yakın trafo', value_m: 3021, state: 'ask', ask: 'Başkent EDAŞ' },
    { key: 'wait', text: 'bekleme yeri: otopark', value_m: 140, state: 'ok', limit_m: 300 },
    { key: 'rival', text: 'en yakın rakip DC', value_m: 770, state: 'ok', limit_m: 500 }] };

describe('Güven ve onay checks', () => {
  it('always nine checks in the draft order, nothing invented without data', () => {
    const cs = buildChecks({ ck, lim: DEFAULT_LIMITS });
    expect(cs.map(c => c.key)).toEqual([...KEYS]);
    const st = Object.fromEntries(cs.map(c => [c.key, c.state]));
    expect(st).toEqual({ rules: 'ok', robust: 'unknown', rival: 'ok', grid: 'warn', money: 'unknown', demand: 'unknown', backtest: 'unknown', field: 'unknown', assume: 'unknown' });
    expect(decisionSentence(cs)).toBe('9 kontrolün sonucu: 2 geçti, 1 dikkat istiyor, 6 kontrolde veri yok.');
    expect(approveRule(cs)).toEqual({ blocked: false, needReason: 7 });
  });
  it('a broken hard rule or a bad field visit fails and closes Onayla', () => {
    const cs = buildChecks({ ck: { ...ck, hard_rules: { ...ck.hard_rules, slope_ok: false } }, field: [{ site_ok: false, checked_at: '2026-12-20T10:00:00Z' }] });
    expect(cs.find(c => c.key === 'rules')!.state).toBe('fail');
    expect(cs.find(c => c.key === 'field')!.text).toContain('20.12.2026');
    expect(approveRule(cs).blocked).toBe(true);
    expect(decisionSentence(cs)).toContain(', 2 kaldı');
  });
  it('robustness: a dropped test is dikkat, or kaldı when config says fail', () => {
    const rob = { by_test: { weights_40: 0.9, data_error: 0.95, cell_size: 0.5, scenario: 1 } };
    expect(buildChecks({ ck, rob, keep: 0.6 })[1].state).toBe('warn');
    expect(buildChecks({ ck, rob, keep: 0.6, lim: { ...DEFAULT_LIMITS, robust_drop: 'fail' } })[1].state).toBe('fail');
    expect(buildChecks({ ck, rob: { by_test: { weights_40: 0.9 } }, keep: 0.6 })[1].state).toBe('ok');
  });
  it('money, demand, backtest and assumptions from real values', () => {
    const cs = buildChecks({ ck, money: { payback_years: 10.2, net_year_tl: 1 }, ses: { district: 'Çankaya', score: 178.1 }, sesMean: 127.8,
      bt: { later: 48, hits: 4, random_mean: 6.16, better_than_random: false }, asm: { n: 12, v: 3 } });
    const by = Object.fromEntries(cs.map(c => [c.key, c]));
    expect(by.money.state).toBe('warn');
    expect(by.money.text).toContain('10,2');
    expect(by.demand.state).toBe('ok');
    expect(by.demand.text).toContain('ilçe düzeyi');
    expect(by.backtest.state).toBe('warn');
    expect(by.backtest.text).toContain('rastgeleden iyi değil');
    expect(by.assume.state).toBe('unknown');
    expect(buildChecks({ ck, money: { payback_years: 6, net_year_tl: 1 } })[4].state).toBe('ok');
    expect(buildChecks({ ck, money: { payback_years: null, net_year_tl: -1 } })[4].state).toBe('warn');
  });
});
