/** Money panel of Gerekçe kartı: pure helpers, unit tested. The panel prices one suggestion through
 *  POST /finance/evaluate-batch when "Geri dönüşü hesapla" is pressed; nothing is calculated while typing. */
import { t } from '../i18n';
import { MONEY_FIELDS } from './money';

/** The six fields that are always shown, and the ones kept under "Yıllık giderler". */
export const MAIN_FIELDS = ['capex_per_kw_tl', 'grid_connection_tl', 'tariff_tl_per_kwh', 'energy_cost_tl_per_kwh', 'sessions_per_day', 'kwh_per_session'] as const;
export const ADV_FIELDS = ['opex_share_of_capex', 'rent_tl_per_m2_year', 'site_area_m2', 'discount_rate'] as const;
export const LIVE_FIELDS = [...MAIN_FIELDS, ...ADV_FIELDS] as const;

const THOUSANDS = /^[1-9]\d{0,2}(\.\d{3})+$/;

/** What was typed, as numbers; an empty or unreadable field is left out (Otomatik for sessions and rent). */
export function inputsOf(form: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of [...MONEY_FIELDS, 'rent_tl_per_m2_year']) {
    const t = (form[f] ?? '').trim();
    // "16.700,5" and "12,4" are Turkish; "16.700" is sixteen thousand seven hundred (dots in groups of three), "12.4" is 12.4
    const raw = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : THOUSANDS.test(t) ? t.replace(/\./g, '') : t;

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

/** The label of a field in a sentence ("Satış fiyatı", "Alan"): the form label without its unit. */
export const fieldLabel = (k: string) => (k === 'sessions_per_day' || k === 'kwh_per_session' ? t('lm.l.' + k) : t('money.' + k).replace(/ \(.*\)$/, ''));

type Res = { payback_years: number | null; net_year_tl: number | null; missing?: Record<string, string[]> };

/** The inputs a result still needs. The discount rate is only for the NPV, so it is not listed. */
export function missingFields(missing: Record<string, string[]> | undefined): string[] {
  return [...new Set(Object.entries(missing || {}).filter(([k]) => k !== 'npv').flatMap(([, v]) => v))];
}

/** True when one of the fields is under "Yıllık giderler" (the panel then opens that part). */
export const inAdvanced = (keys: string[]) => keys.some(k => (ADV_FIELDS as readonly string[]).includes(k));

/** The one sentence of the result box. */
export function paybackSentence(r: Res | null | undefined): { kind: 'ok' | 'long' | 'huge' | 'never' | 'missing'; text: string } | null {
  if (!r) return null;
  const y = r.payback_years;
  if (y != null) {
    if (y > 50) return { kind: 'huge', text: t('lm.res.huge') };
    const v = y.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return y > 12 ? { kind: 'long', text: t('lm.res.long', { y: v }) } : { kind: 'ok', text: t('lm.res.ok', { y: v }) };
  }
  if (r.net_year_tl != null) return { kind: 'never', text: t('lm.res.never') };
  return { kind: 'missing', text: t('lm.res.missing', { list: missingFields(r.missing).map(fieldLabel).join(', ') }) };
}
