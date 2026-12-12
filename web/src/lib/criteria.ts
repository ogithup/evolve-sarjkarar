/** Fixed colour, topic and direction per criterion (ONB-12, ONB-15). Same order as the API's `criteria`.
 *  Texts (formula, source) come from GET /criteria/meta; colours are kept here so maps work before it arrives. */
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
