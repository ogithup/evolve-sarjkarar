// Güven ve onay (24 Dec): eight checks (Varsayımlar taken out), decision sentence, approve rule.
import { describe, expect, it } from 'vitest';
import { approveRule, buildChecks, decisionNote, decisionSentence, firstSentences, firstSite, KEYS, moneyChanged, winSuffix } from '../../src/lib/guvenonay';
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
    expect(buildChecks({ ck, money: { payback_years: 2.5, net_year_tl: 1 } })[4].state).toBe('ok');
    expect(buildChecks({ ck, money: { payback_years: null, net_year_tl: -1 } })[4].state).toBe('warn');
  });
});

describe('first site and the note to the decision maker', () => {
  const picks = [{ seq: 1, score: 61 }, { seq: 2, score: 55 }, { seq: 3, score: 48 }];
  const choice = { rank: 2, final: true, missing: [], never: [], ranking: [2, 3, 1], payback_years: 7.5, runner_up: { rank: 3, payback_years: 8.4 }, tie: false };
  const first = { basis: 'money' as const, final: true, runs: 101, order: [3, 2, 1], close: false, close_margin: 10, money_missing: 0, money_at: {},
    sites: [{ rank: 1, win_rate: 0.1, percent: 10 }, { rank: 2, win_rate: 0.32, percent: 32 }, { rank: 3, win_rate: 0.58, percent: 58 }] };
  it('the first of the test order is the first site; before the tests the money ranking, then the score', () => {
    expect(firstSite({ picks, choice, first })).toMatchObject({ rank: 3, basis: 'money', final: true, tested: true, order: [3, 2, 1] });
    expect(firstSite({ picks, choice, first: { ...first, basis: 'score', final: false } })).toMatchObject({ rank: 3, basis: 'score', final: false });
    expect(firstSite({ picks, choice })).toMatchObject({ rank: 2, basis: 'money', tested: false });
    expect(firstSite({ picks })).toMatchObject({ rank: 1, basis: 'score', final: false, tested: false });
    expect(firstSite({ picks, first: { ...first, runs: 0 } })).toMatchObject({ tested: false });
    expect(firstSite({ picks: [] })).toBeNull();
  });
  it('the percent sentence takes the Turkish ending of the number', () => {
    const e = (n: number) => `%${n}${winSuffix(n)}`;
    expect([58, 50, 30, 100, 7, 4, 90, 2, 0].map(e)).toEqual(["%58'inde", "%50'sinde", "%30'unda", "%100'ünde", "%7'sinde", "%4'ünde", "%90'ında", "%2'sinde", "%0'ında"]);
  });
  it('sentences of the first-site box', () => {
    const s = (f: any, extra: any = {}) => firstSentences({ first: f, rank: 3, changed: false, ...extra });
    expect(s(first)).toEqual(["Denemelerin %58'inde en iyi yer 3 numara çıktı."]);
    expect(s({ ...first, close: true })[1]).toBe('Kesin kazanan yok, ikisini de sahada görün.');
    expect(s({ ...first, basis: 'score', final: false, money_missing: 2 })).toContain('Geçici: 2 öneride para değeri yok, uygunluk puanına göre hesaplandı.');
    expect(s(first, { changed: true })).toContain('Değerler değişti, testleri yeniden çalıştırın.');
    expect(s(null)).toEqual(['Testleri çalıştırın.']);
  });
  it('money values saved after the test make its percent old', () => {
    expect(moneyChanged({ '1': 'a', '2': 'b' }, { '2': { at: 'b' }, '1': { at: 'a' } })).toBe(false);
    expect(moneyChanged({ '1': 'a' }, { '1': { at: 'a2' } })).toBe(true);
    expect(moneyChanged({ '1': 'a' }, { '1': { at: 'a' }, '2': { at: 'b' } })).toBe(true);
    expect(moneyChanged({}, {})).toBe(false);
  });
  it('three sentences: where, why (money or score), how sure', () => {
    const n = decisionNote({ seq: 2, mahalle: 'Ata Mah.', cellId: 'BQ-49', type: 'DC', kw: 120, score: 55, basis: 'money', choice,
      payback: 7.5, n: 3, win: 82, warns: [] });
    expect(n.split(/(?<=\.) (?=[A-ZÇĞİÖŞÜ])/).length).toBe(3);
    expect(n).toContain('Ata Mah. bölgesindeki Öneri 2');
    expect(n).toContain('7,5 yılda');
    expect(n).toContain('Öneri 3: 8,4 yıl');
    expect(n).toContain("%82'sinde");
    const s2 = decisionNote({ seq: 1, mahalle: '', cellId: 'AD-28', type: 'AC', kw: 22, score: 61, basis: 'score', n: 3, warns: [] });
    expect(s2).toContain('puanına göre');
    expect(s2).toContain('Testler henüz çalıştırılmadı');
  });
});

// --- surroundings in the checks (fx.*)
import { buildChecks as bc, decisionNote as dn } from '../../src/lib/guvenonay';
import { DEFAULT_LIMITS as LIM2 } from '../../src/lib/warnings';

{
const pl = (d: number, extra: object = {}) => ({ dist_m: d, lonlat: [32.7, 39.9], from: [32.7, 39.9], ...extra });
const fx = {
  transit: { has_layer: true, bus: pl(120, { count: 7, near_m: 400 }), metro: pl(540, { near_m: 800 }) }, kgm: null, road: pl(180, { lanes: 4 }),
  trafo: pl(644, { kv: null }), line: pl(310, { kv: 154 }), poi: { fuel: pl(117, { name: 'Örnek Petrol – Macunköy' }), market: null, avm: null, park: null },
  rival: pl(322, { kw: 120 }), unreg: pl(260, { source: 'OSM', count: 1 }), land: { kind: 3, label: 'ticaret' }, values: {}, crit: {}, inner: true,
};
const ck = { hard_rules: { slope_ok: true, not_excluded: true, spacing_ok: true, spacing_min_m: 300 }, facts: fx,
  operator_checks: [{ key: 'grid', text: 'en yakın trafo', value_m: 644, state: 'ask', ask: 'Başkent EDAŞ' },
    { key: 'wait', text: 'bekleme yeri: akaryakıt', value_m: 117, state: 'ok', limit_m: 300 },
    { key: 'rival', text: 'en yakın rakip DC', value_m: 322, state: 'warn', limit_m: 500 }] };
const txt = (cs: ReturnType<typeof bc>, k: string) => cs.find(c => c.key === k)!.text;

describe('Güven ve onay sentences with the surroundings', () => {
  const cs = bc({ ck, rob: { by_test: { weights_40: 1, data_error: 0.9 } }, money: { payback_years: 2.1, net_year_tl: 5 }, demand: { sessions_per_day: 2.4, auto: true },
    ses: { district: 'Yenimahalle', score: 130 }, sesMean: 120, lim: LIM2 });
  it('keeps eight checks', () => expect(cs.map(c => c.key)).toEqual(['rules', 'robust', 'rival', 'grid', 'money', 'demand', 'backtest', 'field']));
  it('robust: the noise test also moves the new items', () => expect(txt(cs, 'robust')).toContain('enerji hattı ve şarj noktası değerlerine de %10'));
  it('rival and wait name the unlisted charger and the fuel station; the unlisted one makes it "dikkat"', () => {
    expect(txt(cs, 'rival')).toContain("EPDK'da kaydı olmayan şarj noktası da 260 m'de");
    expect(txt(cs, 'rival')).toContain('Akaryakıt (Örnek Petrol – Macunköy) 117 m ötede');
    expect(cs.find(c => c.key === 'rival')!.state).toBe('warn');
  });
  it('grid: the 154 kV line next to the substation', () => expect(txt(cs, 'grid')).toContain('154 kV enerji hattı 310 m'));
  it('money: the demand estimate is named only when the cars were left empty', () => {
    expect(txt(cs, 'money')).toContain('talep tahmini (2,4 araç/gün) kullanıldı');
    expect(txt(cs, 'money')).toContain('7 durağı, metro girişini ve 260 m');
    const typed = bc({ ck, money: { payback_years: 2.1, net_year_tl: 5 }, demand: { sessions_per_day: 2.4, auto: false }, lim: LIM2 });
    expect(txt(typed, 'money')).not.toContain('talep tahmini');
  });
  it('demand names what supports it', () => expect(txt(cs, 'demand')).toContain('400 m içinde 7 durak'));
  it('without facts nothing is added', () => {
    const plain = bc({ ck: { ...ck, facts: null }, money: { payback_years: 2.1, net_year_tl: 5 }, lim: LIM2 });
    expect(txt(plain, 'rival')).not.toContain('kaydı olmayan');
    expect(txt(plain, 'grid')).not.toContain('enerji hattı');
  });
  it('the note to the decision maker names the surroundings and uses the same warning sentence', () => {
    const note = dn({ seq: 1, mahalle: 'Ostim', cellId: 'BD-12', type: 'DC', kw: 120, score: 58, basis: 'score', n: 3, win: 58, facts: fx as any,
      warns: [{ level: 'o', code: 'rival_near', value: 260 }], lim: LIM2 });
    expect(note).toContain("Çevrede 400 m içinde 7 otobüs durağı, 540 m'de metro girişi ve 180 m'de 4 şeritli bir ana yol var; arazi ticaret alanı.");
    expect(note).toContain("EPDK'da kaydı olmayan şarj noktası 260 m'de");
  });
});
}
