/** Small pure helpers of the Gerekçe kartı and Güven screens (#76, #77), kept here so they can be unit tested. */
import { t } from '../i18n';

/** Rate of one suggestion for the chosen test chip ('all' = the answer's own rate and label). */
export function rateOf(site: any, test: string, good = 0.85, mid = 0.6): { rate: number; label: string } {
  if (test === 'all' || site.by_test?.[test] == null) return { rate: site.rate, label: site.label };
  const r = site.by_test[test];
  return { rate: r, label: r >= good ? 'guvenilir' : r >= mid ? 'orta' : 'tartismali' };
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
