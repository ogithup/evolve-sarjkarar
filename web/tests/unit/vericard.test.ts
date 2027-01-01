import { describe, expect, it } from 'vitest';
import { cardHtml, distText, rankOf, valueWord } from '../../src/lib/cellcard';

const info = {
  site: null, people_400m: 6100, trafo_m: 1840, dc_m: 412, road_m: 39, confidence_label: 'orta',
  facility: { hours: 'bilinmiyor', wheelchair: 'bilinmiyor' },
  context: { mahalle: { name: 'Metin Akkuş Mah.', off: 8412, pop: 9000 }, kgm: null },
};

describe('Veri cell card (simplified)', () => {
  it('turns a 0-1 value into one of five words at 0.2 / 0.4 / 0.6 / 0.8', () => {
    expect(valueWord('nufus', 0.1)).toBe('çok az');
    expect(valueWord('nufus', 0.36)).toBe('az');
    expect(valueWord('nufus', 0.4)).toBe('orta');
    expect(valueWord('elektrik', 0.72)).toBe('yakın');
    expect(valueWord('rakip', 0.95)).toBe('çok uzak');
  });
  it('writes distances in m below a kilometre and km above', () => {
    expect(distText(412)).toBe('410 m');
    expect(distText(1840)).toBe('1,8 km');
  });
  it('ranks a value among the scored cells', () => {
    const s = Float64Array.from([0.1, 0.2, 0.3, 0.4]);
    expect(rankOf(s, 0.35)).toBe(0.75);
    expect(rankOf(s, 0.05)).toBe(0);
  });
  it('shows people, rank and the registered population, and no "bilinmiyor" or data confidence', () => {
    const h = cardHtml({ name: 'BT-56', mah: 'Metin Akkuş Mah.', layer: 'nufus', layerLabel: 'Nüfus', value: 0.36, rank: 0.38, info });
    expect(h).toContain('Kare BT-56');
    expect(h).toContain('0,36');
    expect(h).toContain('>az<');
    expect(h).toContain('400 m içinde ≈ 6.100 kişi yaşıyor');
    expect(h).toContain('100 kareden 38 tanesinden daha kalabalık');
    expect(h).toContain('kayıtlı nüfusu 8.412');
    expect(h).not.toContain('bilinmiyor');
    expect(h).not.toContain('güven');
  });
  it('gives an eliminated cell its reason and no value', () => {
    const h = cardHtml({ name: 'AE-43', masked: 'park / orman / yeşil alan', layer: 'nufus', value: 0.5, info: { ...info, site: { name: 'Ofis', n_dc: 1, n_ac: 0 } } });
    expect(h).toContain('Bu kare elendi');
    expect(h).toContain('kayıtlı istasyon var');
    expect(h).not.toContain('Çelişkiler');
    expect(h).not.toContain('vk-val');
  });
  it('adds the "approximate" line only on approximate layers and a known facility only', () => {
    const h = cardHtml({ name: 'X', layer: 'elektrik', layerLabel: 'Elektrik', value: 0.72, approx: true,
      info: { ...info, facility: { hours: '7/24 (otopark, OSM)', wheelchair: 'bilinmiyor' } } });
    expect(h).toContain('En yakın trafo merkezi ≈ 1,8 km');
    expect(h).toContain('kapasitesi bilinmiyor');
    expect(h).toContain('7/24 (otopark, OSM)');
    expect(h).not.toContain('engelli');
  });
});
