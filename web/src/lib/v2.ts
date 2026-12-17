/** Small pure helpers of the Gerekçe kartı and Güven screens (#76, #77), kept here so they can be unit tested. */
import { t } from '../i18n';

/** Rate and label of one suggestion for the chosen test chip; the answer's overall ones when that test did not run. */
export function rateOf(site: any, test: string): { rate: number; label: string } {
  const rate = site.by_test?.[test], label = site.by_test_label?.[test];
  return rate == null || !label ? { rate: site.rate, label: site.label } : { rate, label };
}

/** The badge of one operator check row; it comes only from the answer's `state`. */
export function badge(row: any): { cls: string; text: string } {
  if (row.state === 'ask') return { cls: 'ask', text: t('gk.state.ask', { who: row.ask }) };
  if (row.state === 'unknown') return { cls: 'ask', text: row.note || t('gk.state.unknown') };
  if (row.state === 'warn') return { cls: 'warnb', text: t('gk.state.warn') };
  if (row.key === 'rival') return { cls: 'okb', text: t('gk.state.okRival') };
  if (row.key === 'spacing' && row.limit_m) return { cls: 'okb', text: t('gk.state.okSpacing', { m: row.limit_m }) };
  return { cls: 'okb', text: t('gk.state.ok') };
}
