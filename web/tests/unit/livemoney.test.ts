// Money panel of Gerekçe kartı: typed values only, the answer only after "Geri dönüşü hesapla".
import { describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { fieldLabel, fromListSentence, inAdvanced, inputsOf, limitText, missingFields, paybackClass, paybackSentence, paybackText, thSentence, thState, thSummary } from '../../src/lib/livemoney';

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
    expect([2, 3, 4, 5, 6, 8, 13, null].map(paybackClass)).toEqual(['pb1', 'pb1', 'pb2', 'pb2', 'pb3', 'pb4', 'pb4', 'pb5']);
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
  it('names the boxes that came from the ready list, in the order of the panel', () => {
    expect(fromListSentence({ type: 'AC', from_list: ['site_area_m2', 'capex_per_kw_tl', 'discount_rate', 'tariff_tl_per_kwh'] }))
      .toBe('Boş bıraktığın kutular hazır (Orta) AC fiyat listesinden alındı: Cihaz + montaj, Satış fiyatı, Alan, İskonto oranı.');
    expect(fromListSentence({ type: 'DC', from_list: [] })).toBeNull();
    expect(fromListSentence(null)).toBeNull();
  });
  it('price boxes say that VAT is excluded, and a sentence still uses the bare name', () => {
    for (const k of ['capex_per_kw_tl', 'grid_connection_tl', 'tariff_tl_per_kwh', 'energy_cost_tl_per_kwh', 'rent_tl_per_m2_year'])
      expect(t('money.' + k)).toMatch(/ \(KDV hariç\)$/);
    expect(t('money.site_area_m2')).not.toMatch(/KDV/);
    expect(fieldLabel('grid_connection_tl')).toBe('Şebeke bağlantısı');
    expect(fieldLabel('rent_tl_per_m2_year')).toBe('Kira');
  });
  it('names the missing fields, but not the discount rate that only the NPV needs', () => {
    expect(missingFields({ npv: ['discount_rate'] })).toEqual([]);
    expect(missingFields({ net_year: ['opex_share_of_capex', 'tariff_tl_per_kwh'], npv: ['discount_rate'] })).toEqual(['opex_share_of_capex', 'tariff_tl_per_kwh']);
    expect(inAdvanced(['tariff_tl_per_kwh'])).toBe(false);
    expect(inAdvanced(['tariff_tl_per_kwh', 'site_area_m2'])).toBe(true);
  });
});

describe('how much is enough (thresholds): 5 y attractive, 3 y strict', () => {
  const dc = {
    sessions_per_day: { '5': { kind: 'min', value: 12.41 }, '3': { kind: 'min', value: 17.61 } },
    capex_per_kw_tl: { '5': { kind: 'max', value: 11352.7 }, '3': { kind: 'max', value: 6321.1 } },
    tariff_tl_per_kwh: { '5': { kind: 'min', value: 14.301 }, '3': { kind: 'min', value: 17.8 } },
  } as any;
  const ac = { capex_per_kw_tl: { '5': { kind: 'never', value: null }, '3': { kind: 'never', value: null } },
    grid_connection_tl: { '5': { kind: 'never', value: null }, '3': { kind: 'never', value: null } },
    sessions_per_day: { '5': { kind: 'min', value: 7.96 }, '3': { kind: 'min', value: 11.1 } },
    tariff_tl_per_kwh: { '5': { kind: 'min', value: 25.45 }, '3': { kind: 'min', value: 32.9 } } } as any;
  it('shows a limit on the safe side: "en az" rounded up, "en çok" rounded down', () => {
    expect(limitText('sessions_per_day', dc.sessions_per_day['5'])).toBe('12,5 araç/gün');
    expect(limitText('capex_per_kw_tl', dc.capex_per_kw_tl['5'])).toBe('11.352 ₺/kW');
    expect(limitText('tariff_tl_per_kwh', dc.tariff_tl_per_kwh['5'])).toBe('14,31 ₺/kWh');
    expect(limitText('opex_share_of_capex', { kind: 'max', value: 0.1449 })).toBe('%14 (0,14)');
  });
  it('one sentence under each box: attractive (5 y) first, then what takes it to 3 y', () => {
    expect(thSentence('sessions_per_day', dc.sessions_per_day, 5, 3)).toBe('Cazip sayılan 5 yılda ödemesi için en az 12,5 araç/gün olmalı; 3 yıla inmesi için 17,7 araç/gün ya da üstünde olmalı.');
    expect(thSentence('capex_per_kw_tl', dc.capex_per_kw_tl, 5, 3)).toBe('Cazip sayılan 5 yılda ödemesi için en çok 11.352 ₺/kW olabilir; 3 yıla inmesi için 6.321 ₺/kW ya da altında olmalı.');
    expect(thSentence('capex_per_kw_tl', ac.capex_per_kw_tl, 5, 3)).toBe('Tek başına yetmez: bu kalemi değiştirmek süreyi 5 yılın altına indirmez.');
    expect(thSentence('site_area_m2', undefined, 5, 3)).toBeNull();
  });
  it('colours by what is typed: strict target, attractive target, neither, nothing typed', () => {
    const s = (v?: number) => thState(dc.sessions_per_day, v, 5, 3);
    expect([s(20), s(14), s(10), s(undefined)]).toEqual(['g', 'm', 'x', 'n']);
    expect(thState(dc.capex_per_kw_tl, 20000, 5, 3)).toBe('x');
    expect(thState(ac.capex_per_kw_tl, 16700, 5, 3)).toBe('x');      // never: whatever is typed does not help alone
  });
  it('the paragraph on top', () => {
    const d = (y: number | null, th: any) => ({ type: 'DC', kw: 120, limits: { good: 5, great: 3 }, payback_years: y, demand: { estimate: 9.52, used: 9.52 }, thresholds: th }) as any;
    expect(thSummary(d(7.92, dc), false)).toBe('Cazip sayılan 5 yıla inmesi için günde en az 12,5 araç gelmeli (tahmin: 9,5) ya da satış fiyatı en az 14,31 ₺/kWh olmalı (her biri tek başına, diğer değerler aynı kalırsa). 3 yıla inmesi için günde en az 17,7 araç gelmeli (tahmin: 9,5) ya da satış fiyatı en az 17,80 ₺/kWh olmalı.');
    expect(thSummary(d(null, ac), true)).toBe('Yazdığın değerlerle (boşlar hazır listeden) bu yer parasını geri çıkarmaz. Cazip sayılan 5 yıla inmesi için günde en az 8,0 araç gelmeli (tahmin: 9,5) ya da satış fiyatı en az 25,45 ₺/kWh olmalı (her biri tek başına, diğer değerler aynı kalırsa). 3 yıla inmesi için günde en az 11,1 araç gelmeli (tahmin: 9,5) ya da satış fiyatı en az 32,90 ₺/kWh olmalı. Cihaz ve şebeke maliyeti tek başına yetmez.');
    expect(thSummary(d(4.2, dc), false)).toMatch(/^Cazip sayılan 5 yılın dışına çıkmaması için günde en az 12,5 araç gelmeli \(tahmin: 9,5\) ve satış fiyatı en az 14,31 ₺\/kWh olmalı \(diğer değerler aynı kalırsa\)\. 3 yıla inmesi için/);
    expect(thSummary(null, false)).toBeNull();
  });
});

import { fillSet, fillText, isFilled, type ThData } from '../../src/lib/livemoney';
const FD = { type: 'DC', kw: 120, limits: { good: 5, great: 3 }, payback_years: 8, demand: { estimate: 10, used: 10 }, thresholds: {},
  fill: { '5': { capex_per_kw_tl: 15000.7, tariff_tl_per_kwh: 14.301, sessions_per_day: 12.41, opex_share_of_capex: 0.0834 },
          '3': { capex_per_kw_tl: 9000.2, tariff_tl_per_kwh: 20, sessions_per_day: 18 } } } as unknown as ThData;
describe('single "5 yıl" / "3 yıl" button that fills every box', () => {
  it('rounds on the safe side: a price or a demand up, a cost down', () => {
    expect(fillSet(FD, 5)).toEqual({ capex_per_kw_tl: 15000, tariff_tl_per_kwh: 14.31, sessions_per_day: 12.5, opex_share_of_capex: 0.08 });
    expect(fillSet(FD, 3)?.capex_per_kw_tl).toBe(9000);
  });
  it('is null when the server has no such set', () => {
    expect(fillSet({ ...FD, fill: { '5': null } } as unknown as ThData, 5)).toBeNull();
    expect(fillSet({ ...FD, fill: undefined } as unknown as ThData, 5)).toBeNull();
    expect(fillSet(null, 5)).toBeNull();
  });
  it('is selected while every box holds the value it wrote, and not after one is changed', () => {
    const set = fillSet(FD, 5), form: Record<string, string> = {};
    for (const [k, v] of Object.entries(set!)) form[k] = fillText(v);
    expect(isFilled(set, form)).toBe(true);
    expect(isFilled(fillSet(FD, 3), form)).toBe(false);
    expect(isFilled(set, { ...form, sessions_per_day: '13' })).toBe(false);
    expect(isFilled(set, { ...form, tariff_tl_per_kwh: '' })).toBe(false);
    expect(isFilled(null, form)).toBe(false);
  });
});
