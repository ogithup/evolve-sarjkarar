/** Places named in sentences (24 Dec): "en yakın trafo", "ana yola", "Market", "rakip DC istasyon", "Öneri 3" become
 *  links that show the place on the map. The API gives each place with the point its distance was measured from. Pure. */
export type Place = { lonlat: [number, number]; from: [number, number]; dist_m: number; label: string; source?: string; rank?: number };
export type Places = Partial<Record<'trafo' | 'rival' | 'wait' | 'road' | 'spacing', Place>>;
export type Seg = { text: string; key?: keyof Places };

const PATTERNS: [keyof Places, RegExp][] = [
  ['trafo', /(en yakın |bilinen bir |yakındaki )?trafo(nun|ya|dan|su)?/i],
  ['rival', /(halka açık |en yakın )?rakip DC( istasyon(u|a|dan)?)?/i],
  ['wait', /(en yakın )?bekleme yeri|market|AVM|otopark|akaryakıt|dinlenme tesisi/i],
  ['road', /ana yol(a|dan|un|u)?/i],
];

/** The text cut into plain parts and links: the first mention of every place that has a point. */
export function splitPlaces(text: string, places?: Places | null): Seg[] {
  if (!places || !text) return [{ text }];
  const hits: { a: number; b: number; key: keyof Places }[] = [];
  const add = (key: keyof Places, re: RegExp) => {
    const m = re.exec(text);
    if (m && m[0] && !hits.some(h => m.index < h.b && m.index + m[0].length > h.a)) hits.push({ a: m.index, b: m.index + m[0].length, key });
  };
  for (const [k, re] of PATTERNS) if (places[k]) add(k, re);
  const sp = places.spacing;
  if (sp?.rank != null) add('spacing', new RegExp(`Öneri ${sp.rank}(?!\\d)['’]?[a-zçğıöşü]*|komşu öneri`, 'i'));
  if (!hits.length) return [{ text }];
  hits.sort((x, y) => x.a - y.a);
  const out: Seg[] = [];
  let at = 0;
  for (const h of hits) { if (h.a > at) out.push({ text: text.slice(at, h.a) }); out.push({ text: text.slice(h.a, h.b), key: h.key }); at = h.b; }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

export const metres = (d: number) => (d >= 1000 ? (d / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' km' : `${Math.round(d)} m`);
