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

// --- "how much is enough": the sentences under each box and the paragraph on top (POST /finance/thresholds) ---

export type Th = { kind: 'min' | 'max' | 'never' | 'any'; value: number | null };
export type ThData = { type: string; kw: number; limits: { bad: number; warn: number }; payback_years: number | null;
  demand: { estimate: number; used: number }; thresholds: Record<string, Record<string, Th>> };

const r0 = (v: number) => Math.round(v).toLocaleString('tr-TR');
const r1 = (v: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const r2 = (v: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const UNITS: Record<string, { f: (v: number) => string; step: number }> = {
  capex_per_kw_tl: { f: v => r0(v) + ' ₺/kW', step: 1 }, grid_connection_tl: { f: v => r0(v) + ' ₺', step: 1 },
  tariff_tl_per_kwh: { f: v => r2(v) + ' ₺/kWh', step: 0.01 }, energy_cost_tl_per_kwh: { f: v => r2(v) + ' ₺/kWh', step: 0.01 },
  sessions_per_day: { f: v => r1(v) + ' araç/gün', step: 0.1 }, kwh_per_session: { f: v => r1(v) + ' kWh', step: 0.1 },
  opex_share_of_capex: { f: v => '%' + r0(v * 100) + ' (' + r2(v) + ')', step: 0.01 }, rent_tl_per_m2_year: { f: v => r0(v) + ' ₺/m²/yıl', step: 1 },
  site_area_m2: { f: v => r0(v) + ' m²', step: 1 },
};
/** A limit as it is shown: rounded so that the shown number is still on the safe side ("en az" up, "en çok" down). */
export function limitText(k: string, th: Th): string {
  const u = UNITS[k], q = u.step, x = th.value as number;
  const v = th.kind === 'min' ? Math.ceil(x / q - 1e-9) * q : Math.floor(x / q + 1e-9) * q;
  return u.f(v);
}

/** 'g' good (≤ warn years), 'o' near the limit, 'x' over the limit, 'n' nothing typed / no way to tell. */
export function thState(th: Record<string, Th> | undefined, typed: number | undefined, bad: number, warn: number): 'g' | 'o' | 'x' | 'n' {
  if (!th || typed == null) return 'n';
  const t12 = th[String(bad)], t9 = th[String(warn)];
  const ok = (x: Th | undefined) => !x || x.kind === 'any' ? true : x.kind === 'never' || x.value == null ? false : x.kind === 'min' ? typed >= x.value : typed <= x.value;
  if (!ok(t12)) return 'x';
  return ok(t9) ? 'g' : 'o';
}

/** The sentence under one box. */
export function thSentence(k: string, th: Record<string, Th> | undefined, bad: number, warn: number): string | null {
  const a = th?.[String(bad)], b = th?.[String(warn)];
  if (!a || !b) return null;
  if (a.kind === 'never') return t('lm.th.never', { a: bad });
  if (a.kind === 'any') return t('lm.th.any', { a: bad });
  const first = t(a.kind === 'max' ? 'lm.th.max' : 'lm.th.min', { a: bad, x: limitText(k, a) });
  if (b.kind === 'never') return first + ' ' + t('lm.th.no9', { b: warn });
  if (b.kind === 'any') return first + ' ' + t('lm.th.any9', { b: warn });
  return first + ' ' + t(b.kind === 'max' ? 'lm.th.max9' : 'lm.th.min9', { b: warn, y: limitText(k, b) });
}

/** The paragraph on top: the payback with the values that stand now, and the two things that matter most. */
export function thSummary(d: ThData | null | undefined, typedAny: boolean): string | null {
  if (!d) return null;
  const { bad } = d.limits, th = d.thresholds;
  const ses = th.sessions_per_day?.[String(bad)], tar = th.tariff_tl_per_kwh?.[String(bad)];
  const y = d.payback_years;
  const lead = y != null ? t(typedAny ? 'lm.sum.pbTyped' : 'lm.sum.pb', { y: r1(y) }) : t(typedAny ? 'lm.sum.neverTyped' : 'lm.sum.never');
  const parts: string[] = [];
  if (ses?.kind === 'min') parts.push(t('lm.sum.ses', { v: r1(Math.ceil((ses.value as number) * 10 - 1e-9) / 10), e: r1(d.demand.estimate) }));
  if (tar?.kind === 'min') parts.push(t('lm.sum.tar', { v: limitText('tariff_tl_per_kwh', tar) }));
  const need = y != null && y <= bad
    ? t('lm.sum.stay', { a: bad }) : t('lm.sum.reach', { a: bad });
  const tail = parts.length ? ' ' + need + ' ' + parts.join(y != null && y <= bad ? ' ' + t('lm.sum.and') + ' ' : ' ' + t('lm.sum.or') + ' ') + ' ' + t(y != null && y <= bad ? 'lm.sum.should' : 'lm.sum.should0') : '';
  const cost = y == null && th.capex_per_kw_tl?.[String(bad)]?.kind === 'never' && th.grid_connection_tl?.[String(bad)]?.kind === 'never' ? ' ' + t('lm.sum.cost') : '';
  return lead + tail + cost;
}
