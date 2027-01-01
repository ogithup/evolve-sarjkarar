// Surroundings as sentences (Yer seç card, Gerekçe kartı, Güven ve onay): every template, with data and without.
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS as L } from '../../src/lib/warnings';
import { envLines, laneSentence, moneyNote, opFull, partLine, trafficWhy, warnFull, whyDiff, type Facts } from '../../src/lib/facts';

const at = (d: number, extra: object = {}) => ({ dist_m: d, lonlat: [32.7, 39.9] as [number, number], from: [32.71, 39.91] as [number, number], ...extra });
const base = (): Facts => ({
  transit: { has_layer: true, bus: at(120, { count: 7, near_m: 400 }) as any, metro: at(540, { near_m: 800 }) as any },
  kgm: null,
  road: at(180, { lanes: 4 }) as any,
  trafo: at(644, { kv: null }) as any, line: at(310, { kv: 154 }) as any,
  wait: null,
  poi: { fuel: at(117, { name: 'Örnek Petrol – Macunköy' }) as any, market: at(246, { name: 'Örnek Market' }) as any, avm: null, park: null },
  rival: at(322, { kw: 120 }) as any, unreg: at(260, { source: 'OSM', count: 1 }) as any,
  land: { kind: 3, label: 'ticaret' },
  values: { 'trafik.road': 0.5, 'trafik.kgm': null, 'trafik.transit': 0.55, 'elektrik.trafo': 0.22, 'elektrik.line': 0.4, 'anayol.dist': 0.9,
    'anayol.lanes': 1, 'rakip.dc': 0.24, 'rakip.unreg': 0.1 },
  crit: { trafik: 0.52, nufus: 0.3, market: 0.4, anayol: 0.77, elektrik: 0.27, rakip: 0.21, arsa: 0.91 },
  inner: true,
});
const text = (segs: { text: string }[]) => segs.map(s => s.text).join('');

describe('three lines of "Neden burası?"', () => {
  it('line 1: stops, metro, KGM missing, named fuel and market, no mall', () => {
    const l = envLines(base(), { lim: L })[0];
    expect(l.group).toBe('mus');
    expect(text(l.segs)).toBe("En yakın otobüs durağı 120 m'de, 400 m içinde 7 durak var; metro girişi 540 m'de. 400 m içinde KGM sayım noktası yok, bu yüzden trafik yol sınıfından tahmin edildi (≈). Akaryakıt (Örnek Petrol – Macunköy) 117 m'de, market (Örnek Market) 246 m'de; 1 km içinde AVM yok.");
    expect(l.segs.filter(s => s.place).map(s => s.text)).toContain("120 m'de");
  });
  it('line 1 with a KGM point and without stops or names', () => {
    const f = base();
    f.kgm = at(380, { aadt: 18400, road: 'D750', in_score: true }) as any;
    f.transit = { has_layer: true, bus: at(700, { count: 0, near_m: 400 }) as any, metro: null };
    f.poi.fuel = at(117, { name: null }) as any;
    const s = text(envLines(f, { lim: L })[0].segs);
    expect(s).toContain("380 m'deki KGM sayım noktasında günde 18.400 araç geçiyor");
    expect(s).toContain('400 m içinde otobüs durağı yok');
    expect(s).toContain('800 m içinde metro girişi yok');
    expect(s).toContain("Akaryakıt 117 m'de");
    expect(s).not.toContain('(≈)');
  });
  it('line 1 says so when the window has no stop or metro layer', () => {
    const f = base();
    f.transit = { has_layer: false, bus: null, metro: null };
    expect(text(envLines(f, { lim: L })[0].segs)).toContain('Durak ve metro verisi yok');
  });
  it('line 2: substation, power line, main road with lanes and the points of a named criterion', () => {
    const l = envLines(base(), { lim: L, pts: { anayol: 11 } })[1];
    expect(l.group).toBe('kur');
    expect(text(l.segs)).toBe("Trafo 644 m'de, 154 kV enerji hattı 310 m'de; en yakın ana yol 180 m'de ve 4 şeritli (11 puan).");
  });
  it('line 2 without lanes, substation or line', () => {
    const f = base();
    f.road = at(180, { lanes: null }) as any; f.trafo = null; f.line = null;
    expect(text(envLines(f, { lim: L })[1].segs)).toBe("Yakında kayıtlı trafo yok, enerji hattı kaydı yok; en yakın ana yol 180 m'de (şerit bilgisi yok).");
  });
  it('line 3: land, both rivals and the triangle only when a rival is under the limit', () => {
    const l = envLines(base(), { lim: L })[2];
    expect(l.group).toBe('kaz');
    expect(text(l.segs)).toBe("Arazi ticaret alanı. Yakında rakip var: halka açık DC istasyon 322 m'de, EPDK'da kaydı olmayan şarj noktası 260 m'de.");
    expect(l.warn).toBe(true);
    const f = base();
    f.rival = at(900, { kw: 120 }) as any; f.unreg = null; f.land = null;
    const far = envLines(f, { lim: L })[2];
    expect(text(far.segs)).toBe("Arazi türü belirsiz. 500 m içinde rakip yok.");
    expect(far.warn).toBe(false);
  });
  it('an unlisted charger alone is a rival under the same limit', () => {
    const f = base();
    f.rival = null;
    const l = envLines(f, { lim: L })[2];
    expect(text(l.segs)).toContain("EPDK'da kaydı olmayan şarj noktası 260 m'de");
    expect(l.warn).toBe(true);
  });
  it('line 2 and 1 carry the triangle of their own warnings (levels r and o only)', () => {
    const ls = envLines(base(), { lim: L, warns: [{ level: 'o', code: 'grid_mid', value: 1200 }, { level: 'o', code: 'wait_far', value: 400 }] });
    expect(ls.map(l => l.warn)).toEqual([true, true, true]);
    const u = envLines(base(), { lim: L, warns: [{ level: 'u', code: 'grid_far', value: null }] });
    expect(u[1].warn).toBe(false);
  });
  it('facts without the data layers say nothing false', () => {
    const f = base();
    f.kgm = null; f.wait = null; f.poi = { fuel: null, market: null, avm: null, park: null }; f.unreg = null;
    const s = text(envLines(f, { lim: L })[0].segs);
    expect(s).toContain('1 km içinde AVM yok');
    expect(s).not.toContain('Akaryakıt');
  });
});

describe('warnings with surroundings', () => {
  it('rival: both, only the unlisted one, only the EPDK one', () => {
    const w = { level: 'o' as const, code: 'rival_near', value: 260 };
    expect(warnFull(w, L, base())).toContain("EPDK'da kaydı olmayan şarj noktası 260 m'de");
    const f = base(); f.rival = at(900) as any;
    expect(warnFull(w, L, f)).toContain("EPDK'da kaydı olmayan");
    expect(warnFull(w, L, f)).not.toContain('322');
    const g = base(); g.unreg = null;
    expect(warnFull({ ...w, value: 322 }, L, g)).toBe('Halka açık rakip DC istasyon 322 m uzakta; 500 m\'den yakın olduğu için müşteriyi paylaşabilir.');
  });
  it('transformer far: the power line decides how close the grid is', () => {
    const w = { level: 'o' as const, code: 'grid_mid', value: 1480 };
    const f = base(); f.line = at(2100, { kv: 154 }) as any;
    expect(warnFull(w, L, f)).toContain("154 kV enerji hattı 2.100 m'de, yani şebeke yakın sayılmaz");
    expect(warnFull(w, L, base())).toContain('şebeke yakın, ama bağlantı noktası ve kapasite Başkent EDAŞ\'a sorulmalı');
    const g = base(); g.line = null;
    expect(warnFull(w, L, g)).not.toContain('enerji hattı');
  });
  it('edge score: what holds it up and what pulls it down', () => {
    const w = { level: 'o' as const, code: 'edge', value: 42 };
    const s = warnFull(w, L, base(), { keep: 'trafik', drop: 'market' });
    expect(s).toContain('Bu puanı durak ve metro yakınlığı ayakta tutuyor');
    expect(s).toContain("market / AVM'ye daha çok önem verirsen");
    expect(warnFull(w, L, base())).not.toContain('ayakta');
  });
  it('no facts: the plain sentence of the warning', () => {
    expect(warnFull({ level: 'o', code: 'edge', value: 42 }, L, null)).toMatch(/^Puan 42/);
  });
});

describe('setup, parts and operator rows', () => {
  it('traffic value told from its parts, and the lanes', () => {
    expect(trafficWhy(base())).toBe("Bu değer: KGM sayımı yok, yol sınıfı orta (0,50); 400 m içinde 7 durak ve 540 m'de metro girişi (0,55).");
    const f = base(); f.kgm = at(380, { aadt: 18400, road: '', in_score: true }) as any; f.values['trafik.kgm'] = 0.84;
    expect(trafficWhy(f)).toContain('KGM sayımı günde 18.400 araç (0,84)');
    expect(trafficWhy({ ...base(), inner: false })).toBe('');
    expect(laneSentence(base())).toBe('Yol 4 şeritli.');
    const g = base(); g.road = at(180, { lanes: null }) as any;
    expect(laneSentence(g)).toBe('');
  });
  it('one line per criterion under "Puan nereden geldi?"', () => {
    expect(partLine('trafik', base())).toBe("Değer 0,52. KGM sayımı yok, bu yüzden yol sınıfı kullanıldı (orta, 0,50). Otobüs ve metro 0,55: 400 m içinde 7 durak, metro 540 m.");
    expect(partLine('elektrik', base())).toBe("Değer 0,27. Trafo 644 m (0,22) ve 154 kV enerji hattı 310 m (0,40) birlikte hesaba girdi.");
    expect(partLine('anayol', base())).toBe("Ana yol 180 m'de ve 4 şeritli: 0,77.");
    expect(partLine('rakip', base())).toBe("Değer 0,21. EPDK'daki rakip DC 322 m (0,24) ve EPDK'da kaydı olmayan şarj noktası 260 m (0,10) birlikte hesaba girdi.");
    expect(partLine('market', base())).toBe("En yakın market 246 m, akaryakıt 117 m; 1 km içinde AVM yok.");
    expect(partLine('arsa', base())).toContain('Arazi ticaret alanı');
    expect(partLine('nufus', base())).toBeNull();
  });
  it('operator rows carry the line, the named place and the unlisted charger', () => {
    const grid = opFull({ key: 'grid', text: 'en yakın trafo', value_m: 644, state: 'ask', ask: 'Başkent EDAŞ' }, base(), L);
    expect(grid).toContain("154 kV enerji hattı 310 m'de: şebeke yakın, ama bağlantı noktası ve kapasite yine Başkent EDAŞ'a sorulmalı.");
    const wait = opFull({ key: 'wait', text: 'bekleme yeri: akaryakıt', value_m: 117, state: 'ok', limit_m: 300 }, base(), L);
    expect(wait).toContain("Akaryakıt (Örnek Petrol – Macunköy) 117 m ötede");
    expect(wait).toContain("Market (Örnek Market) 246 m'de");
    const rival = opFull({ key: 'rival', text: 'en yakın rakip DC', value_m: 322, state: 'warn', limit_m: 500 }, base(), L);
    expect(rival).toContain("EPDK'da kaydı olmayan şarj noktası da 260 m'de");
    expect(opFull({ key: 'park', text: '', value_m: null, state: 'unknown' }, base(), L)).not.toContain('undefined');
    expect(opFull({ key: 'rival', text: '', value_m: 322, state: 'warn', limit_m: 500 }, null, L)).not.toContain('kaydı olmayan');
  });
});

describe('why is my cell not first, and the money line', () => {
  it('pairs the facts of both cells for the criteria that cost most', () => {
    const mine = base(); mine.trafo = at(1480) as any; mine.line = null;
    const best = base(); best.trafo = at(210) as any; best.line = at(90, { kv: 154 }) as any;
    const s = whyDiff([['elektrik', -12], ['trafik', -5]], mine, best, { mine: 'BD-12', rank: 1 });
    expect(s).toContain("Elektrik (BD-12'de trafo 1.480 m; Öneri 1'de trafo 210 m, hat 90 m)");
    expect(s).toContain('Trafik');
  });
  it('states the demand of the cell and what moves it', () => {
    const d = { sessions_per_day: 2.4, k_cell: 1.19, k_ses: 1.05, sockets: 2, base: 0.96, used: 2.4,
      drivers: { criteria: { trafik: { cell: 0.6, mean: 0.4, weight: 0.5 }, nufus: { cell: 0.3, mean: 0.3, weight: 0.3 }, rakip: { cell: 0.2, mean: 0.3, weight: 0.2 } },
        parts: { 'trafik.transit': 0.9, 'rakip.unreg': 0.1 } } };
    const auto = moneyNote(d, true, base(), L);
    expect(auto).toContain('Boş bıraktığın için bu karenin tahmini talebi kullanıldı: 2,4 araç/gün');
    expect(auto).toContain('2 soket × 0,96 araç × kare çarpanı 1,19 × ilçe çarpanı 1,05');
    expect(auto).toContain('7 durak ve metro girişi trafiği artırıyor');
    expect(auto).toContain("260 m'deki kayıtsız şarj noktası rakip payını biraz azaltıyor");
    const manual = moneyNote(d, false, base(), L);
    expect(manual).toContain('Günlük araç sayısını sen yazdığın için bu karenin talep tahmini (2,4 araç/gün) hesaba girmedi');
    expect(manual).not.toContain('Boş bıraktığın');
  });
});
