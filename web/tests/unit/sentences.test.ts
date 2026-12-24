// Draft v3 (24 Dec): Yer seç and Gerekçe kartı say every check, slider position and operator row as one sentence.
import { describe, expect, it } from 'vitest';
import { cellCard, levelSentence, opSentence, pointsOf, radiusSentences, setupSentences, shifted, weakest, whatIf } from '../../src/lib/sentences';
import { CRITERIA } from '../../src/lib/criteria';
import { LEVELS } from '../../src/lib/levels';
import tr from '../../src/i18n/tr.json';

const D = tr as Record<string, string>;
const eq = Array(7).fill(1 / 7);
// one cell (n = 1): criterion k has value crit[k]
const crit1 = (v: number[]) => Float32Array.from(v);

describe('slider sentences', () => {
  it('every criterion has a sentence at every level, with the level first', () => {
    for (const k of CRITERIA) for (const lv of LEVELS) {
      const s = levelSentence(k, lv);
      expect(s.lead).toBe(D['ys.lv.' + lv] + ':');
      expect(s.text).toMatch(/\.$/);
      expect(s.text).not.toContain('ys.');
    }
    expect(levelSentence('trafik', 'cok').text).toBe('Trafiği yoğun yollara yakın kareler belirgin biçimde öne çıkar.');
    expect(levelSentence('elektrik', 'az').text).toBe('Trafoya yakın kareler neredeyse hiç dikkate alınmaz.');
  });
  it('radius sentences: the limit, the rule, and a hint when few are found', () => {
    expect(radiusSentences(1000, 10, 40, 300)).toEqual([
      'Seçtiğin karenin 1 km çevresinde en fazla 10 yer önerilir.',
      'Öneriler birbirine en az 300 m uzak olur. Puanı 40 ve üstü olan kare uygun sayılır.']);
    expect(radiusSentences(1000, 10, 40, 300, 6)[2]).toBe('1 km içinde yalnızca 6 uygun yer bulundu. Daha fazlası için yarıçapı 2 km yap.');
    expect(radiusSentences(500, 10, 40, 300, 2)[2]).toContain('yarıçapı 1 km yap');
    expect(radiusSentences(2000, 10, 40, 300, 2)[2]).toContain('Başka bir kare');
    expect(radiusSentences(1000, 5, 40, 300, 5)).toHaveLength(2);
  });
});

describe('kare card', () => {
  const base = { el: true, minScore: 40, spacing: 300, inList: false, nearest: { rank: 1, dist: 335 } };
  it('low score: four checks, the last one fails with the missing points', () => {
    const c = cellCard({ ...base, mask: 0, score: 34, weakest: 'rakip' });
    expect(c.state).toBe('low');
    expect(c.checks.map(x => x.ok)).toEqual([true, true, true, false]);
    expect(c.checks[3].text).toBe('Puan yetersiz. Puanı 34, eşik 40. Listeye girmek için 6 puan daha gerekiyor.');
    expect(c.summary).toContain('Puanı en çok düşüren: yakınında rakip DC istasyon var.');
    expect(c.todo).toContain('en yakın öneri 1 numara, 335 m ötede');
  });
  it('suitable pick: listed first, with setup', () => {
    const c = cellCard({ ...base, mask: 0, score: 43, inList: true, setup: 'AC 22 kW öneriliyor.' });
    expect(c.state).toBe('ok');
    expect(c.summary).toMatch(/Senin seçimin.*Puanı 43, eşik 40\. AC 22 kW öneriliyor\./);
    expect(c.checks.every(x => x.ok)).toBe(true);
  });
  it('eliminated: the failing rule is named, no score', () => {
    const mil = cellCard({ ...base, mask: 5, score: 0 });
    expect(mil.state).toBe('out');
    expect(mil.checks[0]).toEqual({ ok: false, text: expect.stringContaining('askerî alan') });
    expect(mil.checks[3].ok).toBeNull();
    expect(mil.summary).toMatch(/^Bu kareye istasyon kurulamaz\./);
    const steep = cellCard({ ...base, mask: 3, score: 0 });
    expect(steep.checks.map(x => x.ok)).toEqual([true, false, true, null]);
    const near = cellCard({ ...base, mask: 6, score: 0 });
    expect(near.checks[2].ok).toBe(false);
    expect(cellCard({ ...base, el: false, mask: 0, score: 0 }).checks[0].text).toContain('alanın dışında');
  });
});

describe('Ne olsaydı girerdi?', () => {
  it('shifted keeps the total at 100 %', () => {
    const w = shifted(eq, 4, 14);
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(w[4]).toBeCloseTo(1 / 7 + 0.14, 9);
  });
  it('finds the smallest raise per criterion and reaches the threshold with it', () => {
    const c = crit1([0.2, 0.2, 0.2, 0.2, 0.9, 0.2, 0.2]);   // strong only on electricity
    expect(pointsOf(c, eq, 0, 1)).toBe(30);
    const rows = whatIf(c, eq, 0, 1, 40);
    expect(rows[0].crit).toBe('elektrik');
    expect(rows[0].need).toBeGreaterThan(0);
    expect(pointsOf(c, rows[0].w!, 0, 1)).toBeGreaterThanOrEqual(40);
    expect(pointsOf(c, shifted(eq, 4, rows[0].need! - 1), 0, 1)).toBeLessThan(40);
    // the weak criteria cannot lift it within 30 points
    expect(rows.filter(r => r.need == null).map(r => r.crit).sort()).toEqual(['anayol', 'arsa', 'market', 'nufus', 'rakip', 'trafik']);
  });
  it('an unavailable criterion is never suggested', () => {
    const c = crit1([0.2, 0.2, 0.2, 0.2, 0.9, 0.2, 0.2]);
    const rows = whatIf(c, eq, 0, 1, 40, [true, true, true, true, false, true, true]);
    expect(rows.find(r => r.crit === 'elektrik')!.need).toBeNull();
  });
  it('weakest = the criterion that costs the most points', () => {
    expect(weakest(crit1([1, 1, 1, 1, 1, 0.1, 1]), eq, 0, 1)).toBe('rakip');
  });
});

describe('Gerekçe kartı sentences', () => {
  it('setup: why this charger, then one sentence per rule', () => {
    const s = setupSentences({ type: 'DC', kw: 120, rule: { road_m: 35, road_max_m: 300, traffic: 0.69, traffic_min: 0.6 }, checks: { road_ok: true, traffic_ok: true } });
    expect(s[0]).toMatch(/^DC 120 kW öneriliyor, çünkü/);
    expect(s[1]).toBe('Ana yola 35 m uzakta; DC için sınır 300 m olduğu için bu koşul tutuyor.');
    expect(s[2]).toBe('Trafik değeri 0,69; DC için en az 0,60 gerekiyor, yeterli.');
    const ac = setupSentences({ type: 'AC', kw: 22, rule: { road_m: 520, road_max_m: 300, traffic: 0.41, traffic_min: 0.6 }, checks: { road_ok: false, traffic_ok: false } });
    expect(ac[0]).toMatch(/^AC 22 kW öneriliyor/);
    expect(ac[1]).toContain('en fazla 300 m olmalı');
    expect(ac[2]).toContain('yetmiyor');
  });
  it('one sentence for each operator row of the API', () => {
    const rows = [
      { key: 'grid', text: 'en yakın trafo', value_m: 2626, state: 'ask', note: 'konum OSM, kapasite bilinmiyor', ask: 'Başkent EDAŞ' },
      { key: 'wait', text: 'bekleme yeri: Otopark', value_m: 87, state: 'ok', limit_m: 300 },
      { key: 'rival', text: 'en yakın rakip DC', value_m: 594, state: 'ok', limit_m: 300 },
      { key: 'spacing', text: "Öneri 9'a", value_m: 300, rank: 9, state: 'ok', limit_m: 300 },
      { key: 'park', text: 'park yerinin işgal riski', value_m: null, state: 'unknown', note: 'veri aranıyor' },
    ];
    const s = rows.map(opSentence);
    expect(s[0]).toBe("En yakın trafo 2.626 m uzakta; konumu OSM'den, kapasitesi bilinmiyor, bu yüzden Başkent EDAŞ'a sorulmalı.");
    expect(s[1]).toContain('Otopark 87 m ötede');
    expect(s[2]).toContain('594 m uzakta');
    expect(s[3]).toContain('9 numara, 300 m ötede');
    expect(s[4]).toContain('sahada bakılmalı');
    for (const x of s) expect(x.split(/[.;]\s/).length).toBeGreaterThan(0);
    expect(opSentence({ key: 'rival', text: '', value_m: 120, state: 'warn', limit_m: 300 })).toContain('yalnızca 120 m');
    expect(opSentence({ key: 'wait', text: 'bekleme yeri', value_m: null, state: 'warn', note: '500 m içinde market yok (OSM)' })).toContain('500 m içinde market yok');
  });
});
