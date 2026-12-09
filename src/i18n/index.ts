import tr from './tr.json';

const dict = tr as Record<string, string>;

/** UI text lookup (Turkish). Missing keys show the key so they are easy to spot. */
export function t(key: string, vars?: Record<string, string | number>): string {
  let s = dict[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split('{' + k + '}').join(String(v));
  return s;
}

export const nf = (v: number, d = 0) => v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const pc = (v: number) => '%' + Math.round(v * 100);
