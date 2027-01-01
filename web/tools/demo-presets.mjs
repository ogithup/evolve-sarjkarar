// The four importance sets of Yer seç (Dengeli, Müşteri, Kurulum, Kazanç), as in src/lib/groups.ts PRESETS.
// tests/unit/demopresets.test.ts fails when the two differ.
export const CRIT = ['trafik', 'nufus', 'market', 'anayol', 'elektrik', 'rakip', 'arsa'];
const GROUP = { mus: ['trafik', 'nufus', 'market'], kur: ['elektrik', 'anayol'], kaz: ['rakip', 'arsa'] };
const LV = f => Object.fromEntries(CRIT.map(k => [k, f(k)]));
const lean = g => LV(k => (GROUP[g].includes(k) ? 'cok' : 'az'));
export const PRE = { dengeli: LV(() => 'orta'), mus: lean('mus'), kur: lean('kur'), kaz: lean('kaz') };
