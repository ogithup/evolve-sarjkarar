/** The money form sends only what was typed: an empty field is left out, so the server answers "unknown". */
export const MONEY_FIELDS = ['capex_per_kw_tl', 'grid_connection_tl', 'land_tl_per_m2', 'site_area_m2', 'tariff_tl_per_kwh',
  'energy_cost_tl_per_kwh', 'opex_share_of_capex', 'sessions_per_day', 'kwh_per_session', 'discount_rate'] as const;
export const MONEY_OUT = ['capex_tl', 'annual_kwh', 'revenue_tl', 'net_year_tl', 'payback_years', 'npv_tl', 'irr'] as const;

export function moneyBody(kw: number, form: Record<string, string>): Record<string, number> {
  const body: Record<string, number> = { kw };
  for (const f of MONEY_FIELDS) {
    const raw = (form[f] ?? '').trim().replace(',', '.');
    const v = Number(raw);
    if (raw !== '' && Number.isFinite(v) && v >= 0) body[f] = v;
  }
  return body;
}

export function moneyText(key: string, v: number | null | undefined): string {
  if (v == null) return 'veri aranıyor';
  if (key === 'irr') return '%' + (v * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
  const s = v.toLocaleString('tr-TR', { maximumFractionDigits: key === 'payback_years' ? 1 : 0 });
  return key.endsWith('_tl') ? s + ' ₺' : s;
}
