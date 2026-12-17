// Pure helpers of #48: plan search, assumption filter and the list of hidden panels.

export type PlanRow = { code: string; created_at?: string; district_name?: string };

const low = (s: string) => s.toLocaleLowerCase('tr');

/** Plans whose id, date (2026-12-12 or 12.12) or district contains the text. */
export function filterPlans<T extends PlanRow>(plans: T[], query: string): T[] {
  const q = low(query.trim());
  if (!q) return plans;
  return plans.filter(p => {
    const d = p.created_at || '';
    const shown = d && `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
    // the code is matched both ways because Turkish lower-casing turns "I" into "ı"
    return [p.code, p.code.toLowerCase(), d, shown, p.district_name || ''].some(v => low(v).includes(q));
  });
}

export const ASM_FILTERS = ['all', 'open', 'approved'] as const;
export type AsmFilter = typeof ASM_FILTERS[number];

export function filterAssumptions<T extends { status: string }>(items: T[], f: AsmFilter): T[] {
  return f === 'all' ? items : items.filter(a => (a.status === 'onayli') === (f === 'approved'));
}

export const toggle = (list: string[], key: string) => (list.includes(key) ? list.filter(k => k !== key) : [...list, key]);
