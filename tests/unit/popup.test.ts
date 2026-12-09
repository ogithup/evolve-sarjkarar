import { describe, expect, it } from 'vitest';
import { KGM_CLASSES, popupHtml } from '../../src/lib/popup';

describe('text of the card that opens when a map mark is clicked', () => {
  it('describes a charging station in words, not in field names', () => {
    const h = popupHtml('stations', { name: 'Örnek AVM', brand: 'ZES', sockets: '2 × DC CCS 120 kW', kw: 120,
      address: 'Kızılay / ANKARA', epdk_no: 'ŞRJ/123', kind: 'dc' });
    expect(h).toContain('<b>Örnek AVM</b>');
    expect(h).toContain('ZES');
    expect(h).toContain('2 × DC CCS 120 kW');
    expect(h).toContain('En yüksek güç: 120 kW');
    expect(h).toContain('Kızılay / ANKARA');
    expect(h).toContain('EPDK no: ŞRJ/123');
    expect(h).toContain('Halka açık DC');
    expect(h).not.toContain('epdk_no');
  });
  it('leaves out station lines that have no data', () => {
    expect(popupHtml('stations', { name: 'Yalnız ad', kind: 'private' })).toBe('<b>Yalnız ad</b><br>Özel (halka açık değil)');
  });
  it('escapes HTML in the data', () => {
    expect(popupHtml('stations', { name: '<img src=x>', kind: 'ac' })).toContain('&lt;img src=x&gt;');
  });
  it('gives the daily vehicles and the road of a KGM count point', () => {
    const h = popupHtml('kgm', { aadt: 106824, motorway: false, road: 'D140', suspect: false });
    expect(h).toContain('106.824 taşıt/gün');
    expect(h).toContain('D140');
    expect(h).toContain('Devlet yolu');
  });
  it('names the traffic class of a KGM road section', () => {
    expect(KGM_CLASSES).toHaveLength(6);
    const h = popupHtml('kgm_lines', { cls: 5, motorway: true });
    expect(h).toContain('20.000–49.999 taşıt/gün');
    expect(h).toContain('Otoyol');
  });
  it('says so when a substation has no voltage tag', () => {
    expect(popupHtml('substations', { kv: 0 })).toContain('gerilim bilinmiyor');
    expect(popupHtml('substations', { kv: 154 })).toContain('154 kV');
  });
  it('names lanes and land use', () => {
    expect(popupHtml('lanes', { lanes: 3 })).toContain('3 şerit');
    expect(popupHtml('landuse', { kind: 2 })).toContain('Sanayi alanı');
  });
  it('names bus stops and metro entrances, which carry no data of their own', () => {
    expect(popupHtml('bus', {})).toContain('Otobüs durağı');
    expect(popupHtml('metro', {})).toContain('Metro girişi');
  });
  it('describes a place by its category, opening hours and wheelchair access', () => {
    const h = popupHtml('poi', { cat: 2, opening: 1, wheelchair: 0 });
    expect(h).toContain('Süpermarket');
    expect(h).toContain('Açılış: 7/24');
    expect(h).toContain('Engelli erişimi: bilinmiyor');
    expect(h).not.toContain('cat');
    const p = popupHtml('poi', { cat: 6, opening: 2, wheelchair: 2 });
    expect(p).toContain('Otopark');
    expect(p).toContain('Açılış: belirli saatler');
    expect(p).toContain('Engelli erişimi: yok');
  });
  it('leaves out numbers it does not have instead of printing NaN or a question mark', () => {
    expect(popupHtml('kgm', { motorway: false })).not.toContain('NaN');
    expect(popupHtml('kgm_lines', { cls: 9, motorway: false })).not.toContain('?');
  });
  it('says which web site an Open Charge Map year refers to', () => {
    expect(popupHtml('ocm', { year: 2021, dc: true })).toContain('Open Charge Map’e eklenme yılı: 2021');
  });
  it('flags a KGM count that does not fit the class of its road', () => {
    expect(popupHtml('kgm', { aadt: 18734, motorway: false, suspect: true })).toContain('Sayım değeri, KGM haritasındaki yol sınıfıyla uyuşmuyor.');
  });
  it('falls back to a plain list for a layer it does not know', () => {
    expect(popupHtml('other', { a: 1 })).toBe('<b>a</b>: 1');
  });
});
