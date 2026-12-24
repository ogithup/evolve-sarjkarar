// 24 Dec: places named in sentences become links
import { describe, expect, it } from 'vitest';
import { splitPlaces, type Places } from '../../src/lib/places';

const P = (extra: Partial<Places> = {}): Places => ({
  trafo: { lonlat: [32.8, 39.9], from: [32.81, 39.9], dist_m: 2610, label: 'Trafo (konum OSM)' },
  wait: { lonlat: [32.8, 39.9], from: [32.81, 39.9], dist_m: 35, label: 'Market (OSM)' },
  road: { lonlat: [32.8, 39.9], from: [32.81, 39.9], dist_m: 61, label: 'Ana yol (OSM)' },
  ...extra });

describe('splitPlaces', () => {
  it('links the first mention of each place that has a point', () => {
    const s = splitPlaces("En yakın trafo 2.610 m uzakta; 2.000 m içinde trafo olmadığı için bağlantı zor.", P());
    expect(s.filter(x => x.key).map(x => [x.key, x.text])).toEqual([['trafo', 'En yakın trafo']]);
    expect(s.map(x => x.text).join('')).toBe("En yakın trafo 2.610 m uzakta; 2.000 m içinde trafo olmadığı için bağlantı zor.");
    const r = splitPlaces('Ana yola 61 m uzakta; DC için sınır 300 m.', P());
    expect(r[0]).toEqual({ text: 'Ana yola', key: 'road' });
    expect(splitPlaces('Müşterinin beklerken gideceği yer var: Market 35 m ötede.', P()).find(x => x.key)?.text).toBe('Market');
  });
  it('no point, no link; the next suggestion only by its own number', () => {
    expect(splitPlaces('En yakın rakip DC istasyon 1.118 m uzakta.', P())).toEqual([{ text: 'En yakın rakip DC istasyon 1.118 m uzakta.' }]);
    const sp = P({ spacing: { lonlat: [1, 2], from: [1, 2], dist_m: 316, label: 'Öneri 3', rank: 3 } });
    expect(splitPlaces("En yakın öneri Öneri 3'e 316 m.", sp).find(x => x.key === 'spacing')?.text).toBe("Öneri 3'e");
    expect(splitPlaces('Öneri 31 burada.', sp).some(x => x.key === 'spacing')).toBe(false);
    expect(splitPlaces('x', null)).toEqual([{ text: 'x' }]);
  });
});
