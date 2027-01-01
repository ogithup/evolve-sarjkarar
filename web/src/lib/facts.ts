/** The surroundings of a pin told as sentences (the Yer seç card, Gerekçe kartı, Güven ve onay, the note to the decision
 *  maker). The numbers come from `facts` of the API (services/facts.py); nothing is written that the data does not say:
 *  a missing layer says "veri yok", a missing place says "yok". Pure functions, unit tested; the words are in tr.json (fx.*).
 *  A sentence is a list of segments: a segment with a `place` is a fact the reader can click to see it on the map. */
import { t } from '../i18n';
import type { Place } from './places';
import { opSentence } from './sentences';
import { warnSentence, type Limits, type Warn } from './warnings';

type Pl = { dist_m: number; lonlat: [number, number]; from: [number, number] };
export type Facts = {
  transit: { has_layer: boolean; bus: (Pl & { count: number; near_m: number }) | null; metro: (Pl & { near_m: number }) | null };
  kgm: (Pl & { aadt: number; road: string; in_score: boolean }) | null;
  road: (Pl & { lanes: number | null }) | null;
  trafo: (Pl & { kv: number | null }) | null;
  line: (Pl & { kv: number | null }) | null;
  wait?: (Pl & { kind: string; label: string; name: string | null; source: string }) | null;
  poi: Record<'avm' | 'market' | 'park' | 'fuel', (Pl & { name: string | null }) | null>;
  rival: (Pl & { kw: number | null }) | null;
  unreg: (Pl & { source: string; count: number }) | null;
  land: { kind: number; label: string } | null;
  values: Record<string, number | null>;
  crit: Record<string, number>;
  inner: boolean;
};
export type Seg = { text: string; place?: Place; title?: string };
export type EnvLine = { group: 'mus' | 'kur' | 'kaz'; segs: Seg[]; warn: boolean };
export type Ctx = { keep?: string; drop?: string };

const nfm = (v: number) => Math.round(v).toLocaleString('tr-TR');
const f2 = (v: number) => v.toFixed(2).replace('.', ',');
const f1 = (v: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const cap = (s: string) => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);
const mt = (d: number) => `${nfm(d)} m`;

const KIND = ['fuel', 'market', 'avm', 'park'] as const;
type Kind = typeof KIND[number];
const kindName = (k: Kind) => t('fx.k.' + k);
const wordOf = (v: number) => t(v < 0.34 ? 'fx.lo' : v < 0.67 ? 'fx.mid' : 'fx.hi');

/** Locative ending of a number said aloud: "Öneri 1'de", "BD-12'de", "Öneri 3'te", "Öneri 6'da". */
export function locNum(n: number): string {
  if (n % 10 === 0) return ({ 10: "'da", 20: "'de", 30: "'da", 40: "'ta", 50: "'de", 60: "'ta", 70: "'te", 80: "'de", 90: "'da" } as Record<number, string>)[n % 100] ?? "'da";
  return ["'da", "'de", "'de", "'te", "'te", "'te", "'da", "'de", "'de", "'da"][n % 10];
}

const place = (p: Pl, label: string): Place => ({ lonlat: p.lonlat, from: p.from, dist_m: p.dist_m, label });
/** A clickable distance: "120 m'de". */
const at = (p: Pl, label: string, suffix = "'de"): Seg => ({ text: `${mt(p.dist_m)}${suffix}`, place: place(p, label), title: label });

type V = string | number | Seg;
/** A tr.json template whose {names} become text or (when given a segment) links. */
function tpl(key: string, vars: Record<string, V> = {}): Seg[] {
  const out: Seg[] = [];
  for (const part of t(key).split(/(\{[a-zA-Z0-9]+\})/)) {
    const m = /^\{([a-zA-Z0-9]+)\}$/.exec(part);
    if (m && m[1] in vars) { const v = vars[m[1]]; out.push(typeof v === 'object' ? v : { text: String(v) }); }
    else if (part) out.push({ text: part });
  }
  return out;
}
const sp = (): Seg => ({ text: ' ' });
const join = (...xs: (Seg[] | Seg | string | null | false | undefined)[]): Seg[] => {
  const out: Seg[] = [];
  for (const x of xs) {
    if (!x) continue;
    for (const s of (typeof x === 'string' ? [{ text: x }] : Array.isArray(x) ? x : [x])) {
      const last = out[out.length - 1];
      if (!s.place && last && !last.place) last.text += s.text; else out.push({ ...s });
    }
  }
  return out;
};
export const plain = (segs: Seg[]) => segs.map(s => s.text).join('');

const near = (p: { dist_m: number } | null | undefined, m: number) => !!p && p.dist_m < m;
const bad = (ws: Warn[] | undefined, ...codes: string[]) => !!ws?.some(w => codes.includes(w.code) && w.level !== 'u');

function dcText(f: Facts): Seg[] { return tpl('fx.dc', { d: at(f.rival!, t('fx.lbl.rival'), "'de") }); }
function unregText(f: Facts, long = false): Seg[] {
  const u = f.unreg!;
  return join(tpl('fx.unreg', { d: at(u, t('fx.lbl.unreg')) }), u.count > 1 && long && t('fx.unregMore', { n: u.count }));
}

/** The three lines of "Neden burası?" under the summary: traffic and demand, electricity and road, rivals and land. */
export function envLines(f: Facts, o: { lim: Limits; warns?: Warn[]; pts?: Record<string, number> }): EnvLine[] {
  // 1 Müşteri: stops and metro, KGM count point, named places to wait at
  const tr = f.transit;
  const s1: Seg[] = [];
  if (!tr.has_layer) s1.push(...tpl('fx.noTransit'));
  else {
    const bus = tr.bus && tr.bus.count > 0 ? tpl('fx.busN', { d: at(tr.bus, t('fx.lbl.bus')), n: tr.bus.count })
      : tr.bus ? tpl('fx.busFar', { d: at(tr.bus, t('fx.lbl.bus')) }) : tpl('fx.busNone');
    const metro = tr.metro && tr.metro.dist_m <= tr.metro.near_m ? tpl('fx.metroN', { d: at(tr.metro, t('fx.lbl.metro')) }) : tpl('fx.metroNone');
    s1.push(...join(bus, '; ', metro, '. '));
  }
  const k = f.kgm;
  s1.push(...join(k && k.in_score ? tpl('fx.kgmN', { d: at(k, t('fx.lbl.kgm'), "'deki"), a: nfm(k.aadt) })
    : k ? tpl('fx.kgmFar', { d: at(k, t('fx.lbl.kgm')) }) : tpl('fx.kgmNone'), ' '));
  const items: Seg[][] = [];
  KIND.forEach(kk => { const p = f.poi[kk]; if (p && p.dist_m <= 1000) items.push(join(tpl(p.name ? 'fx.poiN' : 'fx.poi', { k: items.length ? kindName(kk) : cap(kindName(kk)), n: p.name ?? '', d: at(p, cap(kindName(kk)) + (p.name ? ` · ${p.name}` : '')) }))); });
  const noAvm = !(f.poi.avm && f.poi.avm.dist_m <= 1000);
  const list: Seg[] = [];
  items.forEach((it, n) => list.push(...join(n ? ', ' : '', it)));
  s1.push(...join(list, !!list.length && noAvm && '; ', noAvm && (list.length ? t('fx.avmNone') : cap(t('fx.avmNone'))), '.'));

  // 2 Kurulum: substation, power line, main road with lanes
  const pt = (k: string) => (o.pts?.[k] != null ? ' ' + t('fx.pts', { p: o.pts[k] }) : '');
  const s2: Seg[] = join(f.trafo ? tpl('fx.trafo', { d: at(f.trafo, t('fx.lbl.trafo')) }) : tpl('fx.trafoNone'), ', ',
    f.line ? tpl('fx.line', { kv: f.line.kv ? `${f.line.kv} kV ` : '', d: at(f.line, t('fx.lbl.line')) }) : tpl('fx.lineNone'), pt('elektrik'), '; ',
    f.road ? tpl('fx.road', { d: at(f.road, t('fx.lbl.road')) }) : tpl('fx.roadNone'),
    f.road && (f.road.lanes ? ' ' + t('fx.lanes', { n: f.road.lanes }) : ' ' + t('fx.lanesNone')), pt('anayol'), '.');

  // 3 Kazanç: land, rivals
  const lim = o.lim.rival_ok_m;
  const dcNear = near(f.rival, lim), unNear = near(f.unreg, lim);
  const rv: Seg[] = dcNear || unNear
    ? join(t('fx.rivalYes'), dcNear && dcText(f), dcNear && unNear && ', ', unNear && unregText(f), '.')
    : tpl('fx.rivalNo', { m: lim });
  const s3 = join(f.land ? tpl('fx.land', { k: f.land.label }) : tpl('fx.landNone'), ' ', rv);

  const w = o.warns;
  return [
    { group: 'mus', segs: s1, warn: bad(w, 'wait_far') },
    { group: 'kur', segs: s2, warn: bad(w, 'grid_far', 'grid_mid') },
    { group: 'kaz', segs: s3, warn: dcNear || unNear || bad(w, 'rival_near') },
  ];
}

/** What the suggestion's warning says once the surroundings are known (same wording in the list and on Gerekçe). */
export function warnFull(w: Warn, lim: Limits, f?: Facts | null, ctx?: Ctx): string {
  const base = warnSentence(w, lim);
  if (!f) return base;
  const m = nfm(lim.rival_ok_m);
  switch (w.code) {
    case 'rival_near': {
      const dc = near(f.rival, lim.rival_ok_m) ? f.rival : null, un = near(f.unreg, lim.rival_ok_m) ? f.unreg : null;
      if (dc && un) return t('fx.w.rivalBoth', { d1: nfm(dc.dist_m), u: plain(unregText(f, true)), m });
      if (un && !dc) return t('fx.w.rivalUnreg', { u: plain(unregText(f, true)), m });
      return base;
    }
    case 'grid_far': case 'grid_mid': {
      if (!f.line) return base;
      const close = f.line.dist_m <= lim.trafo_warn_m;
      return `${base} ${t(close ? 'fx.w.lineNear' : 'fx.w.lineFar', { kv: f.line.kv ? `${f.line.kv} kV ` : '', d: mt(f.line.dist_m) })}`;
    }
    case 'edge': {
      if (!ctx?.keep && !ctx?.drop) return base;
      const keepKey = ctx.keep === 'trafik' && !(f.transit.bus?.count || (f.transit.metro && f.transit.metro.dist_m <= f.transit.metro.near_m)) ? 'trafikRoad' : ctx.keep;
      const head = t('fx.w.edgeHead', { s: Math.round(w.value ?? 0), m: lim.min_score, e: lim.min_score + lim.edge_margin - 1 });
      const keep = ctx.keep && t('fx.w.edgeKeep', { k: t('fx.keep.' + keepKey) }), drop = ctx.drop && t('fx.w.edgeDrop', { d: t('fx.dat.' + ctx.drop) });
      return `${head} ${keep ? keep + (drop ? '; ' + drop : '.') : cap(drop || '')}`.trim();
    }
    case 'wait_far': {
      const p = f.poi.fuel && f.poi.fuel.dist_m === w.value ? f.poi.fuel : null;
      return p?.name ? `${base} ${t('fx.w.waitName', { n: p.name })}` : base;
    }
    default: return base;
  }
}

// --- Gerekçe kartı

/** "400 m içinde 7 durak, metro 540 m" (short form for the sub-lines). */
const transitShort = (f: Facts): string => {
  const b = f.transit.bus && f.transit.bus.count > 0 ? f.transit.bus : null, m = f.transit.metro && f.transit.metro.dist_m <= f.transit.metro.near_m ? f.transit.metro : null;
  return [b && t('fx.tr.bus', { n: b.count }), m && t('fx.pl.metro', { d: nfm(m.dist_m) })].filter(Boolean).join(', ') || t('fx.tr.none');
};

const transitBits = (f: Facts): string | null => {
  const b = f.transit.bus && f.transit.bus.count > 0 ? f.transit.bus : null, m = f.transit.metro && f.transit.metro.dist_m <= f.transit.metro.near_m ? f.transit.metro : null;
  if (b && m) return t('fx.tr.both', { n: b.count, d: nfm(m.dist_m) });
  if (b) return t('fx.tr.bus', { n: b.count });
  if (m) return t('fx.tr.metro', { d: nfm(m.dist_m) });
  return f.transit.has_layer ? t('fx.tr.none') : null;
};

/** "Bu değer: KGM sayımı yok, yol sınıfı orta (0,50); ..." after the traffic sentence of the setup; '' without sub-values. */
export function trafficWhy(f?: Facts | null): string {
  const road = f?.values?.['trafik.road'];
  if (!f || !f.inner || road == null) return '';
  const kv = f.values['trafik.kgm'], tv = f.values['trafik.transit'];
  const kgm = f.kgm && f.kgm.in_score && kv != null ? t('fx.tw.kgm', { a: nfm(f.kgm.aadt), v: f2(kv) }) : t('fx.tw.noKgm');
  const bits = tv != null ? transitBits(f) : null;
  return t('fx.tw.head', { kgm, w: wordOf(road), r: f2(road) }) + (bits ? t('fx.tw.transit', { bits, v: f2(tv!) }) : '') + '.';
}
export const laneSentence = (f?: Facts | null): string => (f?.road?.lanes ? t('fx.lanesSent', { n: f.road.lanes }) : '');

/** One sub-line of "Puan nereden geldi?" for a criterion, or null when nothing is known beyond the points. */
export function partLine(k: string, f?: Facts | null): string | null {
  if (!f) return null;
  const v = f.values, c = f.crit?.[k];
  const val = (x: number | null | undefined) => (x == null ? '' : f2(x));
  switch (k) {
    case 'trafik': {
      const road = v['trafik.road'];
      if (!f.inner || c == null || road == null) return null;
      const kv = v['trafik.kgm'], tv = v['trafik.transit'];
      const kgm = f.kgm && f.kgm.in_score && kv != null ? t('fx.pl.kgm', { a: nfm(f.kgm.aadt), v: val(kv) }) : t('fx.pl.noKgm', { w: wordOf(road), r: val(road) });
      const bits = tv != null ? transitShort(f) : null;
      return `${t('fx.pl.val', { v: val(c) })} ${kgm}${bits ? ' ' + t('fx.pl.transit', { v: val(tv), bits }) : ''}`;
    }
    case 'elektrik': {
      const tv = v['elektrik.trafo'], lv = v['elektrik.line'];
      if (!f.inner || c == null || tv == null) return null;
      const parts = lv != null && f.line ? t('fx.pl.elBoth', { t: f.trafo ? mt(f.trafo.dist_m) : '', tv: val(tv), kv: f.line.kv ? `${f.line.kv} kV ` : '', l: mt(f.line.dist_m), lv: val(lv) })
        : t('fx.pl.elOnly', { t: f.trafo ? mt(f.trafo.dist_m) : '', tv: val(tv) });
      return `${t('fx.pl.val', { v: val(c) })} ${parts}`;
    }
    case 'anayol': {
      if (!f.road || c == null) return null;
      return t(f.road.lanes ? 'fx.pl.road' : 'fx.pl.roadNoLane', { d: nfm(f.road.dist_m), n: f.road.lanes ?? '', v: val(c) });
    }
    case 'rakip': {
      const dv = v['rakip.dc'], uv = v['rakip.unreg'];
      if (!f.inner || c == null || dv == null) return null;
      const dc = f.rival ? t('fx.pl.rvDc', { d: mt(f.rival.dist_m), v: val(dv) }) : t('fx.pl.rvNoDc');
      const un = uv != null && f.unreg ? t(f.rival ? 'fx.pl.rvBoth' : 'fx.pl.rvUnOnly', { d: mt(f.unreg.dist_m), v: val(uv) }) : t('fx.pl.rvNoUn');
      return `${t('fx.pl.val', { v: val(c) })} ${dc} ${un}`;
    }
    case 'market': {
      const got = (['market', 'fuel', 'avm', 'park'] as Kind[]).filter(q => f.poi[q] && f.poi[q]!.dist_m <= 1000);
      const items = got.map((q, n) => `${n ? '' : t('fx.pl.nearest') + ' '}${kindName(q)} ${mt(f.poi[q]!.dist_m)}`).join(', ');
      const noAvm = !got.includes('avm');
      return items ? items + (noAvm ? '; ' + t('fx.avmNone') : '') + '.' : cap(t('fx.pl.noPoi'));
    }
    case 'arsa':
      return c == null ? null : t(f.land ? 'fx.pl.land' : 'fx.pl.landNone', { k: f.land?.label ?? '', v: val(c) });
    default: return null;
  }
}

/** The power line as one sentence (operator rows and the grid check of Güven ve onay); '' without a line. */
export function lineNote(f: Facts | null | undefined, lim: Limits): string {
  const l = f?.line;
  return l ? ' ' + t(l.dist_m <= lim.trafo_warn_m ? 'fx.op.lineNear' : 'fx.op.lineFar', { kv: l.kv ? `${l.kv} kV ` : '', d: mt(l.dist_m) }) : '';
}

const OP_KIND: Record<string, Kind> = { akaryakıt: 'fuel', market: 'market', avm: 'avm', otopark: 'park' };

/** The sentence of one "Operatör gözüyle kontrol" row with the surroundings added. */
export function opFull(r: Parameters<typeof opSentence>[0], f: Facts | null | undefined, lim: Limits): string {
  if (!f) return opSentence(r);
  switch (r.key) {
    case 'grid': {
      return opSentence(r) + lineNote(f, lim);
    }
    case 'wait': {
      if (r.value_m == null) return opSentence(r);
      const kind = OP_KIND[(r.text.replace(/^bekleme yeri:\s*/, '') || '').toLocaleLowerCase('tr-TR')];
      const p = kind ? f.poi[kind] : null;
      const named = p?.name && Math.abs(p.dist_m - r.value_m) <= 5 ? { ...r, text: `bekleme yeri: ${kindName(kind!)} (${p.name})` } : r;
      const other = (['market', 'fuel'] as Kind[]).filter(q => q !== kind).map(q => ({ q, p: f.poi[q] })).find(x => x.p && x.p.dist_m <= 1000);
      return opSentence(named) + (other ? ' ' + t(other.p!.name ? 'fx.op.otherN' : 'fx.op.other', { k: cap(kindName(other.q)), n: other.p!.name ?? '', d: mt(other.p!.dist_m) }) : '');
    }
    case 'rival': {
      const u = f.unreg;
      return !u ? opSentence(r) : `${opSentence(r)} ${t('fx.op.unreg', { d: mt(u.dist_m), more: u.count > 1 ? t('fx.unregMore', { n: u.count }) : '', end: t(u.dist_m < lim.rival_ok_m ? 'fx.op.unregCount' : 'fx.op.unregFar') })}`;
    }
    default: return opSentence(r);
  }
}

// --- "Seçtiğin kare neden 1. değil?"

const side = (k: string, f: Facts): string | null => {
  switch (k) {
    case 'elektrik': return f.trafo ? t('fx.wd.trafo', { d: nfm(f.trafo.dist_m) }) + (f.line ? t('fx.wd.line', { d: nfm(f.line.dist_m) }) : '') : t('fx.wd.noTrafo');
    case 'trafik': return f.kgm && f.kgm.in_score ? t('fx.wd.kgm', { a: nfm(f.kgm.aadt) }) : f.transit.bus?.count ? t('fx.wd.noKgmBus', { n: f.transit.bus.count }) : t('fx.wd.noKgm');
    case 'anayol': return f.road ? t('fx.wd.road', { d: nfm(f.road.dist_m) }) + (f.road.lanes ? t('fx.wd.lanes', { n: f.road.lanes }) : '') : null;
    case 'market': { const p = f.poi.market ?? f.poi.fuel; return p ? t('fx.wd.poi', { d: nfm(p.dist_m) }) : null; }
    case 'rakip': return f.rival ? t('fx.wd.rival', { d: nfm(f.rival.dist_m) }) + (f.unreg ? t('fx.wd.unreg', { d: nfm(f.unreg.dist_m) }) : '') : null;
    default: return null;
  }
};

/** "Farkı en çok yapanlar: Elektrik (BD-12'de trafo 1.480 m; Öneri 1'de trafo 210 m, hat 90 m) ve Trafik (...)". */
export function whyDiff(diff: [string, number][], mine: Facts | null | undefined, best: Facts | null | undefined, who: { mine: string; rank: number }): string {
  const ks = diff.filter(([, v]) => v < 0).slice(0, 2).map(([k]) => k);
  if (!ks.length) return '';
  const one = (k: string) => {
    const a = mine && side(k, mine), b = best && side(k, best);
    const num = Number(who.mine.replace(/\D+/g, '')) || 0;
    const name = t('fx.cn.' + k);
    return a && b ? t('fx.wd.pair', { c: name, a: `${who.mine}${locNum(num)} ${a}`, b: `${t('fx.wd.rank', { r: who.rank })}${locNum(who.rank)} ${b}` }) : name;
  };
  return t('fx.wd.lead', { list: ks.map(one).join(ks.length > 1 ? t('fx.and') : '') });
}

// --- para

export type DemandIn = { sessions_per_day: number; k_cell: number; k_ses: number; sockets: number; base: number; used?: number | null;
  drivers?: { criteria: Record<string, { cell: number; mean: number | null; weight: number }>; parts: Record<string, number | null> } };

/** Under the money panel: where the automatic daily number of cars comes from, or that a typed number replaces it. */
export function moneyNote(d: DemandIn, auto: boolean, f: Facts | null | undefined, lim: Limits): string {
  const v = f1(d.sessions_per_day);
  if (!auto) return t('fx.mn.manual', { v });
  const dirs: string[] = [];
  const tr = f?.transit, drv = d.drivers?.criteria.trafik;
  if (tr?.bus && tr.bus.count > 0 && drv && drv.mean != null && drv.cell >= drv.mean)
    dirs.push(t(tr.metro && tr.metro.dist_m <= tr.metro.near_m ? 'fx.mn.busMetro' : 'fx.mn.bus', { n: tr.bus.count }));
  if (f?.unreg && f.unreg.dist_m < lim.rival_ok_m) dirs.push(t('fx.mn.unreg', { d: nfm(f.unreg.dist_m) }));
  return t('fx.mn.auto', { v, s: d.sockets, b: f2(d.base), k: f2(d.k_cell), e: f2(d.k_ses) }) + (dirs.length ? t('fx.mn.dir', { list: dirs.join(', ') }) : '.');
}

// --- Güven ve onay

/** "Çevrede 400 m içinde 7 otobüs durağı, 540 m'de metro girişi ve 180 m'de 4 şeritli bir ana yol var; arazi ticaret alanı." */
export function envNote(f?: Facts | null): string {
  if (!f) return '';
  const bits: string[] = [];
  if (f.transit.bus && f.transit.bus.count > 0) bits.push(t('fx.en.bus', { n: f.transit.bus.count }));
  if (f.transit.metro && f.transit.metro.dist_m <= f.transit.metro.near_m) bits.push(t('fx.en.metro', { d: nfm(f.transit.metro.dist_m) }));
  if (f.road) bits.push(t(f.road.lanes ? 'fx.en.roadL' : 'fx.en.road', { d: nfm(f.road.dist_m), n: f.road.lanes ?? '' }));
  if (!bits.length) return '';
  const list = bits.length > 1 ? bits.slice(0, -1).join(', ') + t('fx.and') + bits[bits.length - 1] : bits[0];
  return t('fx.en.lead', { list }) + (f.land ? t('fx.en.land', { k: f.land.label }) : '.');
}

/** What supports the demand at this cell (a line added to the "Talep" check). */
export function demandFacts(f?: Facts | null): string {
  if (!f) return '';
  const bits: string[] = [];
  const tb = f.transit.bus && f.transit.bus.count > 0, tm = f.transit.metro && f.transit.metro.dist_m <= f.transit.metro.near_m;
  if (tb && tm) bits.push(t('fx.dm.both', { n: f.transit.bus!.count, d: nfm(f.transit.metro!.dist_m) }));
  else if (tb) bits.push(t('fx.dm.bus', { n: f.transit.bus!.count }));
  else if (tm) bits.push(t('fx.dm.metro', { d: nfm(f.transit.metro!.dist_m) }));
  bits.push(f.kgm && f.kgm.in_score ? t('fx.dm.kgm', { a: nfm(f.kgm.aadt) }) : t('fx.dm.noKgm'));
  return `${t('fx.dm.lead')} ${bits.join('; ')}.` + (f.land ? ' ' + t('fx.land', { k: f.land.label }) : '');
}

/** The line the "Para" check of Güven ve onay adds when the daily number of cars was left empty: what the estimate counts. */
export function moneyCheckNote(d: { sessions_per_day: number } | undefined, auto: boolean, f: Facts | null | undefined, lim: Limits): string {
  if (!d || !auto) return '';
  const bits: string[] = [];
  if (f?.transit.bus && f.transit.bus.count > 0) bits.push(t('fx.go.mBus', { n: f.transit.bus.count }));
  if (f?.transit.metro && f.transit.metro.dist_m <= f.transit.metro.near_m) bits.push(t('fx.go.mMetro'));
  if (f?.unreg && f.unreg.dist_m < lim.rival_ok_m) bits.push(t('fx.go.mUnreg', { d: nfm(f.unreg.dist_m) }));
  const list = bits.length > 1 ? bits.slice(0, -1).join(', ') + t('fx.and') + bits[bits.length - 1] : bits[0];
  return t('fx.go.money', { v: f1(d.sessions_per_day) }) + (list ? ' ' + t('fx.go.moneyCounts', { list }) : '');
}

/** For the "edge score" warning: which criterion holds the score up (the third best, outside the two the summary names) and
 *  which one costs most, from the points of each criterion (`contributions`) and its value (`crit`, 0..1). */
export function ctxOfPoints(points: Record<string, number>, crit: Record<string, number> | undefined): Ctx {
  const ks = Object.keys(points).sort((a, b) => points[b] - points[a]);
  const lost = (k: string) => (crit && crit[k] > 0.01 ? points[k] * (1 / crit[k] - 1) : 0);
  const drop = [...ks].filter(k => points[k] > 0).sort((a, b) => lost(b) - lost(a))[0];
  return { keep: ks[2], drop: drop && lost(drop) >= 1 ? drop : undefined };
}

/** The green / yellow line of a suggestion: the charger type with the two numbers the rule looked at. */
export type ChargerIn = { type: string; kw: number; road_m: number; road_max_m: number; traffic: number; traffic_min: number; road_ok: boolean; traffic_ok: boolean };
export function setupLine(c: ChargerIn, f?: Facts | null): string {
  const a = { t: c.type, kw: c.kw, d: nfm(c.road_m), max: nfm(c.road_max_m), v: f2(c.traffic), min: f2(c.traffic_min) };
  if (c.type === 'DC') return t('fx.su.dc', a) + (f?.kgm?.in_score ? ' ' + t('fx.su.kgm') : '');
  return t(c.road_ok && !c.traffic_ok ? 'fx.su.acTraffic' : !c.road_ok && c.traffic_ok ? 'fx.su.acRoad' : 'fx.su.acBoth', a);
}
