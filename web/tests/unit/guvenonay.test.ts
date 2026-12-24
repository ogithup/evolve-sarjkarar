// Güven ve onay (24 Dec): eight checks (Varsayımlar taken out), decision sentence, approve rule.
import { describe, expect, it } from 'vitest';
import { approveRule, buildChecks, decisionNote, decisionSentence, firstSite, KEYS } from '../../src/lib/guvenonay';
import { DEFAULT_LIMITS } from '../../src/lib/warnings';

const ck = { hard_rules: { slope_ok: true, not_excluded: true, spacing_ok: true, spacing_min_m: 300 },
  operator_checks: [{ key: 'grid', text: 'en yakın trafo', value_m: 3021, state: 'ask', ask: 'Başkent EDAŞ' },
    { key: 'wait', text: 'bekleme yeri: otopark', value_m: 140, state: 'ok', limit_m: 300 },
    { key: 'rival', text: 'en yakın rakip DC', value_m: 770, state: 'ok', limit_m: 500 }] };

describe('Güven ve onay checks', () => {
  it('always eight checks in the draft order, nothing invented without data', () => {
    const cs = buildChecks({ ck, lim: DEFAULT_LIMITS });
    expect(cs.map(c => c.key)).toEqual([...KEYS]);
    const st = Object.fromEntries(cs.map(c => [c.key, c.state]));
    expect(st).toEqual({ rules: 'ok', robust: 'unknown', rival: 'ok', grid: 'warn', money: 'unknown', demand: 'unknown', backtest: 'unknown', field: 'unknown' });
    expect(decisionSentence(cs)).toBe('8 kontrolün sonucu: 2 geçti, 1 dikkat istiyor, 5 kontrolde veri yok.');
    expect(approveRule(cs)).toEqual({ blocked: false, needReason: 6 });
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
  it('money, demand and backtest from real values', () => {
    const cs = buildChecks({ ck, money: { payback_years: 10.2, net_year_tl: 1 }, ses: { district: 'Çankaya', score: 178.1 }, sesMean: 127.8,
      bt: { later: 48, hits: 4, random_mean: 6.16, better_than_random: false } });
    const by = Object.fromEntries(cs.map(c => [c.key, c]));
    expect(by.money.state).toBe('warn');
    expect(by.money.text).toContain('10,2');
    expect(by.demand.state).toBe('ok');
    expect(by.demand.text).toContain('ilçe düzeyi');
    expect(by.backtest.state).toBe('warn');
    expect(by.backtest.text).toContain('rastgeleden iyi değil');
    expect(by.assume).toBeUndefined();
    expect(buildChecks({ ck, money: { payback_years: 6, net_year_tl: 1 } })[4].state).toBe('ok');
    expect(buildChecks({ ck, money: { payback_years: null, net_year_tl: -1 } })[4].state).toBe('warn');
  });
});

describe('first site and the note to the decision maker', () => {
  const picks = [{ seq: 1, score: 61 }, { seq: 2, score: 55 }, { seq: 3, score: 48 }];
  const choice = { rank: 2, final: true, missing: [], never: [], ranking: [2, 3, 1], payback_years: 7.5, runner_up: { rank: 3, payback_years: 8.4 }, tie: false };
  it('money ranking first; a tartışmalı or ciddi suggestion moves back; score when no money', () => {
    expect(firstSite({ picks, choice })).toEqual({ rank: 2, basis: 'money', final: true, moved: [] });
    expect(firstSite({ picks, choice, rob: [{ rank: 2, rate: 0.3, label: 'tartismali' }] })!.rank).toBe(3);
    expect(firstSite({ picks, choice, worst: q => (q === 2 ? 'r' : null) })).toMatchObject({ rank: 3, moved: [2] });
    expect(firstSite({ picks })).toEqual({ rank: 1, basis: 'score', final: false, moved: [] });
    expect(firstSite({ picks: [] })).toBeNull();
  });
  it('three sentences: where, why (money or score), how sure', () => {
    const n = decisionNote({ seq: 2, mahalle: 'Ata Mah.', cellId: 'BQ-49', type: 'DC', kw: 120, score: 55, basis: 'money', choice,
      payback: 7.5, n: 3, rob: { rate: 0.82 }, warns: [] });
    expect(n.split(/(?<=\.) (?=[A-ZÇĞİÖŞÜ])/).length).toBe(3);
    expect(n).toContain('Ata Mah. bölgesindeki Öneri 2');
    expect(n).toContain('7,5 yılda');
    expect(n).toContain('Öneri 3: 8,4 yıl');
    expect(n).toContain('%82');
    const s2 = decisionNote({ seq: 1, mahalle: '', cellId: 'AD-28', type: 'AC', kw: 22, score: 61, basis: 'score', n: 3, warns: [] });
    expect(s2).toContain('puanına göre');
    expect(s2).toContain('Testler henüz çalıştırılmadı');
  });
});
