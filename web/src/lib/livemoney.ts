/** Live money panel (proposal 24 Dec 2026): pure helpers, unit tested. The panel prices every suggestion of the
 *  saved plan through POST /finance/evaluate-batch 300 ms after the last keystroke. */
import { MONEY_FIELDS } from './money';

export const LIVE_FIELDS = ['capex_per_kw_tl', 'grid_connection_tl', 'tariff_tl_per_kwh', 'energy_cost_tl_per_kwh',
  'sessions_per_day', 'kwh_per_session', 'opex_share_of_capex', 'rent_tl_per_m2_year', 'site_area_m2', 'discount_rate'] as const;
export const SCENARIOS = ['kotu', 'orta', 'iyi'] as const;
export type Scenario = typeof SCENARIOS[number] | 'elle' | null;

/** What was typed, as numbers; an empty or unreadable field is left out (Otomatik for sessions and rent). */
export function inputsOf(form: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of [...MONEY_FIELDS, 'rent_tl_per_m2_year']) {
    const t = (form[f] ?? '').trim();
    const raw = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;   // "16.700,5" or "12.4"

    const v = Number(raw);
    if (raw !== '' && Number.isFinite(v) && v >= 0) out[f] = v;
  }
  return out;
}

/** Saved numbers (plan review.money_inputs) back into the form's text fields. */
export function formOf(inputs: Record<string, number> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(inputs || {})) if (typeof v === 'number') out[k] = v.toLocaleString('tr-TR', { maximumFractionDigits: 4, useGrouping: false });
  return out;
}

/** The form a scenario button writes: its example values, with sessions and rent left on Otomatik. */
export function scenarioForm(pre: Record<string, any> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(pre || {})) {
    if (typeof v !== 'number' || k === 'base_scale') continue;
    out[k] = v.toLocaleString('tr-TR', { maximumFractionDigits: 2, useGrouping: false });
  }
  return out;
}

/** 5 colour classes of the pins: ≤ 6, 6–9, 9–12, > 12 years, does not pay back / unknown. */
export const PB_CLASSES = [
  { key: 'pb1', max: 6, color: '#1B873F', label: '≤ 6 yıl' },
  { key: 'pb2', max: 9, color: '#7CB342', label: '6–9 yıl' },
  { key: 'pb3', max: 12, color: '#E89B0C', label: '9–12 yıl' },
  { key: 'pb4', max: Infinity, color: '#C2410C', label: '> 12 yıl' },
] as const;
export const PB_NONE = { key: 'pb5', color: '#9aa3ad', label: 'ödemiyor / eksik' };

export function paybackClass(y: number | null | undefined): string {
  if (y == null) return PB_NONE.key;
  return PB_CLASSES.find(c => y <= c.max)!.key;
}

/** "10,2 y", "50+ y", "ödemiyor" (net ≤ 0) or "—" (an input is missing). */
export function paybackText(r: { payback_years: number | null; net_year_tl: number | null } | null | undefined, unit = ' y'): string {
  if (!r) return '—';
  if (r.payback_years == null) return r.net_year_tl != null ? 'ödemiyor' : '—';
  if (r.payback_years > 50) return '50+' + unit;
  return r.payback_years.toLocaleString('tr-TR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + unit;
}

export const tl = (v: number | null | undefined) => (v == null ? '—' : Math.round(v).toLocaleString('tr-TR') + ' ₺');
export const n2 = (v: number) => v.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
