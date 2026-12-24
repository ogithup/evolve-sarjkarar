// Live money panel (24 Dec proposal): typed values only, scenario buttons fill, pins coloured by payback.
import { describe, expect, it } from 'vitest';
import { inputsOf, paybackClass, paybackText, scenarioForm } from '../../src/lib/livemoney';

describe('live money helpers', () => {
  it('sends only what was typed, Turkish or dot decimals', () => {
    expect(inputsOf({ tariff_tl_per_kwh: '12,4', capex_per_kw_tl: '16.700', grid_connection_tl: '600.000,5', sessions_per_day: '', kwh_per_session: '29.5', discount_rate: 'x' }))
      .toEqual({ tariff_tl_per_kwh: 12.4, capex_per_kw_tl: 16.7, grid_connection_tl: 600000.5, kwh_per_session: 29.5 });
    expect(inputsOf({ rent_tl_per_m2_year: '923' })).toEqual({ rent_tl_per_m2_year: 923 });
    expect(inputsOf({ tariff_tl_per_kwh: '-1' })).toEqual({});
  });
  it('a scenario fills numbers only, never sessions or rent', () => {
    const f = scenarioForm({ capex_per_kw_tl: 16700, tariff_tl_per_kwh: 12.4, base_scale: 0.6, AC: { kwh_per_session: 15.8 } });
    expect(f).toEqual({ capex_per_kw_tl: '16700', tariff_tl_per_kwh: '12,4' });
    expect(inputsOf(f)).toEqual({ capex_per_kw_tl: 16700, tariff_tl_per_kwh: 12.4 });
  });
  it('payback classes and text', () => {
    expect([5, 6, 8, 10.2, 13, null].map(paybackClass)).toEqual(['pb1', 'pb1', 'pb2', 'pb3', 'pb4', 'pb5']);
    expect(paybackText({ payback_years: 10.24, net_year_tl: 1 })).toBe('10,2 y');
    expect(paybackText({ payback_years: 2720, net_year_tl: 1 })).toBe('50+ y');
    expect(paybackText({ payback_years: null, net_year_tl: -5 })).toBe('ödemiyor');
    expect(paybackText({ payback_years: null, net_year_tl: null })).toBe('—');
  });
});
