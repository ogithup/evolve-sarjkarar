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

/** 5 colour classes of the pins: ≤ 3, 3–5, 5–7, > 7 years, does not pay back / unknown. 3 and 5 are the two limits of
 *  the warning marks (payback_warn_y / payback_bad_y, 27 Dec); 7 is where the pin turns from "ciddi" orange to dark. */
export const PB_CLASSES = [
  { key: 'pb1', max: 3, color: '#1B873F', label: '≤ 3 yıl' },
  { key: 'pb2', max: 5, color: '#7CB342', label: '3–5 yıl' },
  { key: 'pb3', max: 7, color: '#E89B0C', label: '5–7 yıl' },
  { key: 'pb4', max: Infinity, color: '#C2410C', label: '> 7 yıl' },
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

/** The sentence under the result: the boxes left empty, which the answer took from the ready (Orta) list of the
 *  suggestion's charger type (`from_list` of POST /finance/evaluate-batch). Null when every box was typed. */
export function fromListSentence(item: { type?: string; from_list?: string[] } | null | undefined): string | null {
  const keys = (LIVE_FIELDS as readonly string[]).filter(k => item?.from_list?.includes(k));
  return keys.length ? t('lm.res.fromList', { t: item?.type ?? '', list: keys.map(fieldLabel).join(', ') }) : null;
}

// --- "how much is enough": the sentences under each box and the paragraph on top (POST /finance/thresholds) ---

export type Th = { kind: 'min' | 'max' | 'never' | 'any'; value: number | null };
/** `limits`: the two targets of the sentences, "cazip" (good, 5 y) and the stricter one (great, 3 y). */
export type ThData = { type: string; kw: number; limits: { good: number; great: number }; payback_years: number | null;
  demand: { estimate: number; used: number }; thresholds: Record<string, Record<string, Th>>;
  /** one value per box for each target year ("5", "3"), all boxes together; null when none reaches it */
  fill?: Record<string, Record<string, number> | null> };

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

/** What the single "5 yıl" / "3 yıl" button writes: one value for every box, from the program's own calculation
 *  (`fill`), rounded on the safe side (a price or a demand up, a cost down). null when there is no such set. */
const MIN_KEYS = ['tariff_tl_per_kwh', 'sessions_per_day', 'kwh_per_session'];
export function fillSet(d: ThData | null | undefined, yr: number): Record<string, number> | null {
  const raw = d?.fill?.[String(yr)];
  if (!raw) return null;
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(raw)) {
    const q = UNITS[k]?.step;
    if (!q || typeof x !== 'number') continue;
    const v = MIN_KEYS.includes(k) ? Math.ceil(x / q - 1e-9) * q : Math.floor(x / q + 1e-9) * q;
    out[k] = Math.round(v * 1e6) / 1e6;
  }
  return Object.keys(out).length ? out : null;
}
/** The button is "selected" while every box still holds the value it wrote. */
export const isFilled = (set: Record<string, number> | null, form: Record<string, string>) => {
  if (!set) return false;
  const typed = inputsOf(form) as Record<string, number | undefined>;
  return Object.entries(set).every(([k, v]) => typed[k] != null && Math.abs((typed[k] as number) - v) < 1e-9);
};
/** The text written into a box (the same notation formOf uses for saved numbers). */
export const fillText = (v: number) => v.toLocaleString('tr-TR', { maximumFractionDigits: 4, useGrouping: false });

/** 'g' reaches the strict target (3 y), 'm' reaches the attractive one (5 y), 'x' does not, 'n' nothing typed / no way to tell. */
export function thState(th: Record<string, Th> | undefined, typed: number | undefined, good: number, great: number): 'g' | 'm' | 'x' | 'n' {
  if (!th || typed == null) return 'n';
  const t5 = th[String(good)], t3 = th[String(great)];
  const ok = (x: Th | undefined) => !x || x.kind === 'any' ? true : x.kind === 'never' || x.value == null ? false : x.kind === 'min' ? typed >= x.value : typed <= x.value;
  if (!ok(t5)) return 'x';
  return ok(t3) ? 'g' : 'm';
}

/** The sentence under one box: what is enough for the attractive target, and what for the stricter one. */
export function thSentence(k: string, th: Record<string, Th> | undefined, good: number, great: number): string | null {
  const a = th?.[String(good)], b = th?.[String(great)];
  if (!a || !b) return null;
  if (a.kind === 'never') return t('lm.th.never', { a: good });
  if (a.kind === 'any') return t('lm.th.any', { a: good });
  const first = t(a.kind === 'max' ? 'lm.th.max' : 'lm.th.min', { a: good, x: limitText(k, a) });
  if (b.kind === 'never') return first + ' ' + t('lm.th.no9', { b: great });
  if (b.kind === 'any') return first + ' ' + t('lm.th.any9', { b: great });
  return first + ' ' + t(b.kind === 'max' ? 'lm.th.max9' : 'lm.th.min9', { b: great, y: limitText(k, b) });
}

/** The paragraph on top: the payback with the values that stand now, and what it takes to reach 5 y and 3 y. */
export function thSummary(d: ThData | null | undefined, typedAny: boolean): string | null {
  if (!d) return null;
  const { good, great } = d.limits, th = d.thresholds;
  const y = d.payback_years;
  // with the ready list alone (nothing typed) there is no lead sentence: the paragraph starts at "Cazip sayılan ..."; typed values are named
  const lead = !typedAny ? null : y != null ? t('lm.sum.pbTyped', { y: r1(y) }) : t('lm.sum.neverTyped');
  const pick = (yr: number) => {
    const ses = th.sessions_per_day?.[String(yr)], tar = th.tariff_tl_per_kwh?.[String(yr)];
    const parts: string[] = [];
    if (ses?.kind === 'min') parts.push(t('lm.sum.ses', { v: r1(Math.ceil((ses.value as number) * 10 - 1e-9) / 10), e: r1(d.demand.estimate) }));
    if (tar?.kind === 'min') parts.push(t('lm.sum.tar', { v: limitText('tariff_tl_per_kwh', tar) }));
    return parts;
  };
  const keep = y != null && y <= good;                       // already attractive: what must not get worse
  const p5 = pick(good), p3 = pick(great);
  const out: string[] = lead ? [lead] : [];
  if (p5.length) out.push(t(keep ? 'lm.sum.stay' : 'lm.sum.reach', { a: good }) + ' ' + p5.join(' ' + t(keep ? 'lm.sum.and' : 'lm.sum.or') + ' ') + ' ' + t(keep ? 'lm.sum.should' : 'lm.sum.should0'));
  if ((y == null || y > great) && p3.length) out.push(t('lm.sum.great', { b: great }) + ' ' + p3.join(' ' + t('lm.sum.or') + ' ') + '.');
  if (y == null && th.capex_per_kw_tl?.[String(good)]?.kind === 'never' && th.grid_connection_tl?.[String(good)]?.kind === 'never') out.push(t('lm.sum.cost'));
  return out.length ? out.join(' ') : null;
}
