// Money panel of Gerekçe kartı: typed values only, the answer only after "Geri dönüşü hesapla".
import { describe, expect, it } from 'vitest';
import { inAdvanced, inputsOf, limitText, missingFields, paybackClass, paybackSentence, paybackText, thSentence, thState, thSummary } from '../../src/lib/livemoney';

describe('live money helpers', () => {
  it('sends only what was typed, Turkish or dot decimals', () => {
    expect(inputsOf({ tariff_tl_per_kwh: '12,4', capex_per_kw_tl: '16.700', grid_connection_tl: '600.000,5', sessions_per_day: '', kwh_per_session: '29.5', discount_rate: 'x' }))
      .toEqual({ tariff_tl_per_kwh: 12.4, capex_per_kw_tl: 16700, grid_connection_tl: 600000.5, kwh_per_session: 29.5 });
    expect(inputsOf({ rent_tl_per_m2_year: '923' })).toEqual({ rent_tl_per_m2_year: 923 });
    expect(inputsOf({ tariff_tl_per_kwh: '-1' })).toEqual({});
  });
  it('a dot is a thousands separator only in groups of three', () => {
    const one = (v: string) => inputsOf({ grid_connection_tl: v }).grid_connection_tl;
    expect([one('16.700'), one('600.000'), one('12,4'), one('12.4'), one('16.700,5'), one('0.1'), one('1.234.567'), one('300.000')])
      .toEqual([16700, 600000, 12.4, 12.4, 16700.5, 0.1, 1234567, 300000]);
    expect([one('0.500'), one('1.5'), one('12.34'), one('1234.567'), one('12.3456')]).toEqual([0.5, 1.5, 12.34, 1234.567, 12.3456]);
  });
  it('payback classes and text', () => {
    expect([5, 6, 8, 10.2, 13, null].map(paybackClass)).toEqual(['pb1', 'pb1', 'pb2', 'pb3', 'pb4', 'pb5']);
    expect(paybackText({ payback_years: 10.24, net_year_tl: 1 })).toBe('10,2 y');
    expect(paybackText({ payback_years: 2720, net_year_tl: 1 })).toBe('50+ y');
    expect(paybackText({ payback_years: null, net_year_tl: -5 })).toBe('ödemiyor');
    expect(paybackText({ payback_years: null, net_year_tl: null })).toBe('—');
  });
  it('the result sentences', () => {
    const s = (y: number | null, net: number | null, missing = {}) => paybackSentence({ payback_years: y, net_year_tl: net, missing });
    expect(s(5.31, 1)).toEqual({ kind: 'ok', text: 'Bu yer parasını 5,3 yılda çıkarır.' });
    expect(s(27.3, 1)).toEqual({ kind: 'long', text: 'Bu yer parasını 27,3 yılda çıkarır; bu çok uzun.' });
    expect(s(12, 1)!.kind).toBe('ok');
    expect(s(80, 1)).toEqual({ kind: 'huge', text: '50 yıldan uzun sürer; bu değerlerle kurulması mantıklı değil.' });
    expect(s(null, -5)).toEqual({ kind: 'never', text: 'Bu değerlerle para geri dönmüyor.' });
    expect(s(null, null, { revenue: ['tariff_tl_per_kwh'], net_year: ['tariff_tl_per_kwh', 'site_area_m2'], rent: ['site_area_m2'] }))
      .toEqual({ kind: 'missing', text: 'Eksik: Satış fiyatı, Alan' });
    expect(paybackSentence(null)).toBeNull();
  });
  it('names the missing fields, but not the discount rate that only the NPV needs', () => {
    expect(missingFields({ npv: ['discount_rate'] })).toEqual([]);
    expect(missingFields({ net_year: ['opex_share_of_capex', 'tariff_tl_per_kwh'], npv: ['discount_rate'] })).toEqual(['opex_share_of_capex', 'tariff_tl_per_kwh']);
    expect(inAdvanced(['tariff_tl_per_kwh'])).toBe(false);
    expect(inAdvanced(['tariff_tl_per_kwh', 'site_area_m2'])).toBe(true);
  });
});

describe('how much is enough (thresholds)', () => {
  const dc = {
    sessions_per_day: { '12': { kind: 'min', value: 7.851 }, '9': { kind: 'min', value: 8.94 } },
    capex_per_kw_tl: { '12': { kind: 'max', value: 21774.9 }, '9': { kind: 'max', value: 18251.2 } },
    tariff_tl_per_kwh: { '12': { kind: 'min', value: 11.2851 }, '9': { kind: 'min', value: 12.01 } },
  } as any;
  const ac = { capex_per_kw_tl: { '12': { kind: 'never', value: null }, '9': { kind: 'never', value: null } },
    grid_connection_tl: { '12': { kind: 'never', value: null }, '9': { kind: 'never', value: null } },
    sessions_per_day: { '12': { kind: 'min', value: 5.31 }, '9': { kind: 'min', value: 5.95 } },
    tariff_tl_per_kwh: { '12': { kind: 'min', value: 18.851 }, '9': { kind: 'min', value: 20.39 } } } as any;
  it('shows a limit on the safe side: "en az" rounded up, "en çok" rounded down', () => {
    expect(limitText('sessions_per_day', dc.sessions_per_day['12'])).toBe('7,9 araç/gün');
    expect(limitText('capex_per_kw_tl', dc.capex_per_kw_tl['12'])).toBe('21.774 ₺/kW');
    expect(limitText('tariff_tl_per_kwh', dc.tariff_tl_per_kwh['12'])).toBe('11,29 ₺/kWh');
    expect(limitText('opex_share_of_capex', { kind: 'max', value: 0.1449 })).toBe('%14 (0,14)');
  });
  it('one sentence under each box', () => {
    expect(thSentence('sessions_per_day', dc.sessions_per_day, 12, 9)).toBe('12 yılda ödemesi için en az 7,9 araç/gün olmalı; 9,0 araç/gün ya da üstünde olursa 9 yıla iner.');
    expect(thSentence('capex_per_kw_tl', dc.capex_per_kw_tl, 12, 9)).toBe('12 yılda ödemesi için en çok 21.774 ₺/kW olabilir; 18.251 ₺/kW ya da altında olursa 9 yıla iner.');
    expect(thSentence('capex_per_kw_tl', ac.capex_per_kw_tl, 12, 9)).toBe('Tek başına yetmez: bu kalemi değiştirmek süreyi 12 yılın altına indirmez.');
    expect(thSentence('site_area_m2', undefined, 12, 9)).toBeNull();
  });
  it('colours by what is typed: good, near the limit, over it, nothing typed', () => {
    const s = (v?: number) => thState(dc.sessions_per_day, v, 12, 9);
    expect([s(10), s(8), s(7), s(undefined)]).toEqual(['g', 'o', 'x', 'n']);
    expect(thState(dc.capex_per_kw_tl, 25000, 12, 9)).toBe('x');
    expect(thState(ac.capex_per_kw_tl, 16700, 12, 9)).toBe('x');      // never: whatever is typed does not help alone
  });
  it('the paragraph on top', () => {
    const d = (y: number | null, th: any) => ({ type: 'DC', kw: 120, limits: { bad: 12, warn: 9 }, payback_years: y, demand: { estimate: 9.52, used: 9.52 }, thresholds: th }) as any;
    expect(thSummary(d(7.92, dc), false)).toBe('Hazır fiyat listesiyle bu yer parasını 7,9 yılda çıkarır. 12 yılın dışına çıkmaması için günde en az 7,9 araç gelmeli (tahmin: 9,5) ve satış fiyatı en az 11,29 ₺/kWh olmalı (diğer değerler aynı kalırsa).');
    expect(thSummary(d(null, ac), true)).toBe('Yazdığın değerlerle (boşlar hazır listeden) bu yer parasını geri çıkarmaz. 12 yılda ödemesi için günde en az 5,4 araç gelmeli (tahmin: 9,5) ya da satış fiyatı en az 18,86 ₺/kWh olmalı (her biri tek başına, diğer değerler aynı kalırsa). Cihaz ve şebeke maliyeti tek başına yetmez.');
    expect(thSummary(null, false)).toBeNull();
  });
});
