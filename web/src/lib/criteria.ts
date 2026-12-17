/** Criteria in the API's fixed order (ONB-12, ONB-15). Colour, unit and topic are defined by GET /criteria/meta
 *  (see criteriaLook); the constants below are only the fallback until it answers or when it fails. */
export const CRITERIA = ['trafik', 'nufus', 'market', 'anayol', 'elektrik', 'rakip', 'arsa'] as const;
export const PROXY = new Set<string>(['trafik', 'elektrik', 'arsa']);
export const CRIT_COLOR: Record<string, string> = {
  trafik: '#E4570F', nufus: '#7B3FE4', market: '#1D6FD6', anayol: '#5B6B7F', elektrik: '#B8860B', rakip: '#C62828', arsa: '#8A4B14',
};
export const TOPICS: { key: string; crit: string[] }[] = [
  { key: 'people', crit: ['nufus'] },
  { key: 'access', crit: ['trafik', 'anayol'] },
  { key: 'demand', crit: ['market'] },
  { key: 'infra', crit: ['elektrik'] },
  { key: 'rivals', crit: ['rakip'] },
  { key: 'money', crit: ['arsa'] },
];

/** What each question counts, short enough for the layer list; the full unit is in the "?" box. */
export const SHORT_UNIT: Record<string, string> = {
  trafik: 'endeks', nufus: 'kişi', market: 'yoğunluk', anayol: 'm', elektrik: 'm', rakip: 'm', arsa: 'endeks',
};

export type CriteriaMeta = { criteria?: { key: string; color?: string; unit?: string; topic?: string }[] };

/** Colour, short unit and topic groups as the endpoint defines them, falling back field by field. */
export function criteriaLook(meta: CriteriaMeta | undefined) {
  const color = { ...CRIT_COLOR }, unit = { ...SHORT_UNIT };
  const topicOf: Record<string, string> = Object.fromEntries(TOPICS.flatMap(g => g.crit.map(c => [c, g.key])));
  for (const m of meta?.criteria ?? []) {
    if (!(m.key in color)) continue;
    // rampOf needs #rrggbb
    if (m.color && /^#[0-9a-f]{6}$/i.test(m.color)) color[m.key] = m.color;
    // the layer list has room for the unit only, not for the note in brackets
    if (m.unit) unit[m.key] = m.unit.split(' (')[0];
    if (TOPICS.some(g => g.key === m.topic)) topicOf[m.key] = m.topic!;
  }
  const topics = TOPICS.map(g => ({ key: g.key, crit: CRITERIA.filter(c => topicOf[c] === g.key) as string[] }));
  return { color, unit, topics };
}

const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');

/** Six steps from a very light tint to the colour itself. */
export function rampOf(color: string): string[] {
  const c = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  return [0.1, 0.25, 0.42, 0.6, 0.8, 1].map(a => '#' + c.map(v => hex(255 + (v - 255) * a)).join(''));
}

/** "1 kare = 100 m × 100 m = 1 ha" for the chosen cell size (ONB-14). */
export function cellAreaLabel(cellM: number): string {
  const ha = (cellM * cellM) / 10000;
  return `1 kare = ${cellM} m × ${cellM} m = ${String(ha).replace('.', ',')} ha`;
}
