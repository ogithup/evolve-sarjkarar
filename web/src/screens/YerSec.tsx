import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { ErrorBox } from '../components/ui';
import { Linked, PlaceLinks } from '../components/Places';
import { metres, type Place } from '../lib/places';
import { Importance } from '../components/Importance';
import { EnvLines } from '../components/Facts';
import { envLines, setupLine, warnFull, type Ctx, type Facts } from '../lib/facts';
import { t } from '../i18n';
import { CRITERIA } from '../lib/criteria';
import { BALANCED, type Levels } from '../lib/groups';
import { cellLonLat, cellName, effective, useCriteria, useGrid, useScores } from '../lib/hooks';
import { MAX_COUNT, clampCount, levelWeights, levelsFromWeights, pct } from '../lib/levels';
import { keepsGrid } from '../lib/area';
import { usePanel } from '../lib/panels';
import { cellCard, kmText, pointsOf, radiusSentences, weakest, whatIf, whyHere } from '../lib/sentences';
import { useDebounced } from '../lib/useDebounced';
import { DEFAULT_LIMITS, commonWarn, cornerOf, markOf, passes, pinName, worstOf, type Limits, type Warn, type WarnFilter } from '../lib/warnings';
import { boxAround } from '../lib/geo';
import { topSpaced } from '../lib/score';
import { snapCell } from '../demo/hooks';
import { nf } from '../i18n';
import MapView, { SCORE_RAMP } from '../map/MapView';
import { useApp, type Level } from '../store/app';

const RADII = [500, 1000, 2000];

/** The worst mark and one sentence per warning under a suggestion row (draft 24 Dec). */
export function WarnList(p: { ws?: any[]; lim: Limits; skip?: Warn | null; facts?: Facts | null; ctx?: Ctx }) {
  if (!p.ws) return null;
  const ws = p.skip ? p.ws.filter(w => !(w.code === p.skip!.code && w.level === p.skip!.level)) : p.ws;
  if (!ws.length && p.ws.length) return null;
  if (!ws.length) return <span className="wl hint"><i className="wi ok" aria-hidden="true">✓</i>{t('warn.ok')}</span>;
  // spans, not a list: the rows are buttons, which hold phrasing content only
  return <span className="wlist">{ws.map((w, n) => <span key={n} className={'wli ' + w.level}><i className={'wi ' + w.level} aria-hidden="true">{w.level === 'u' ? '?' : '!'}</i>
    <span><span className="sr-only">{t('warn.legend.' + w.level)}: </span><Linked text={warnFull(w, p.lim, p.facts, p.ctx)} /></span></span>)}</span>;
}
const SPACING = 300;
const wide = () => typeof innerWidth === 'number' && innerWidth > 900;

/** #75, #96, draft v3 (24 Dec): the map fills the page; "Kareyi seç → Nerede arayalım? → Neye önem veriyorsun?"
 *  floats on the left, the nearby suggestions on the right, and the chosen cell's card opens over the map with one
 *  sentence per check. Levels recolour the map at once (browser); the suggestions follow every change through
 *  POST /yer-sec, which stores nothing; only "Planı kaydet" creates a plan (POST /plans { yer_sec }). */
export default function YerSec() {
  const s = useApp();
  const { color } = useCriteria();
  const qc = useQueryClient();
  const ys = s.ys;
  const setYs = (p: Partial<typeof ys>) => s.set({ ys: { ...useApp.getState().ys, ...p } });
  const { grid, error, isLoading } = useGrid();
  const { sc } = useScores(grid);
  // balanced start (24 Dec): Yer seç opens with every criterion at Orta, not with the experts' AHP weights, so the first
  // map shows only what the data says. Weights from "Ne olsaydı girerdi?" (weightSrc 'slider') are kept as they are.
  useEffect(() => {
    if (s.weightSrc !== 'slider' && !ys.levels) s.set({ weights: levelWeights(BALANCED), weightSrc: 'levels' });
  }, []);
  const [leftOff, flipLeft] = usePanel('yersec.left');
  const [rightOff, flipRight] = usePanel('yersec.right');
  const [pad] = useState(() => (wide() ? { top: 70, bottom: 60, left: 380, right: 400 } : { top: 20, bottom: 20, left: 20, right: 20 }));
  const [focus, setFocus] = useState<{ i: number; k: number } | undefined>();
  // a suggestion clicked in the list or on the map: the map moves and zooms there (24 Dec)
  const [target, setTarget] = useState<{ lonlat: [number, number]; zoom: number; key: number } | undefined>();
  const zoomTo = (lonlat: [number, number], i?: number) => { setTarget({ lonlat, zoom: 15.5, key: Date.now() }); if (i != null) setFocus(undefined); };
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api('/areas') });
  const wins: any[] = areas.data?.[s.district]?.windows ?? [];
  const toWindow = (rank: number) => { setTarget(undefined); s.set({ windowRank: rank, center: null, planId: null, locks: [], bans: [] }); };
  const [cardOpen, setCardOpen] = useState(true);
  // a suggestion clicked in the list or on the map opens its own card over the map (24 Dec), not only the chosen kare
  const [sug, setSug] = useState<any | null>(null);
  // a place a sentence names, shown on the map with a line (24 Dec)
  const [place, setPlace] = useState<{ from: [number, number]; to: [number, number]; label: string; dist: string; key: string } | null>(null);
  const showPlace = (q: Place, k: string) => setPlace({ from: q.from, to: q.lonlat, label: q.label, dist: metres(q.dist_m), key: k + ':' + q.lonlat.join(',') + ':' + Date.now() });
  const [wiOpen, setWiOpen] = useState(false);
  // the map is darkened around the suggestions only after a kare is chosen on this screen, never on arrival
  const [spotOn, setSpotOn] = useState(false);
  const [wf, setWf] = useState<WarnFilter>('all');
  // a district, window or size change clears the cell (#91), so a new grid id here means only its data
  // changed (ignored stations, neighbourhood source): the chosen cell is the same place and stays (#90)
  const cell = ys.cell != null && grid && ys.gridId != null && ys.cell < grid.n ? ys.cell : null;
  useEffect(() => { if (grid && cell != null && ys.gridId !== grid.id) setYs({ gridId: grid.id }); }, [grid?.id, cell]);


  const custom = s.weightSrc === 'slider' && !ys.levels;
  const shownLv: Levels = ys.levels ?? (custom ? levelsFromWeights(s.weights) : BALANCED);
  const body = grid && cell != null ? { grid_id: grid.id, cell_id: String(cell), radius_m: ys.radius, count: ys.count,
    ...(custom ? { weights: effective(s.weights, grid.available) } : { levels: shownLv }) } : null;
  const key = body ? JSON.stringify(body) : '';
  const sent = useDebounced(key, 300);
  // the old list stays (dimmed) while the next one loads, but not one of another work window
  const runKey = ['yersec', s.district, s.windowRank, s.cellM, s.center, sent];
  const run = useQuery({ queryKey: runKey, enabled: !!body && !!sent, retry: false,
    queryFn: ({ signal }) => api('/yer-sec', { body: JSON.parse(sent), signal }),
    placeholderData: (prev: any, q) => (q && keepsGrid(q.queryKey, runKey) ? prev : undefined) });
  const busy = !!body && (sent !== key || run.isFetching);
  const [count, setCount] = useState(String(ys.count));
  const typeCount = (v: string) => { setCount(v); if (String(clampCount(v, ys.count)) === v) setYs({ count: +v }); };
  const fixCount = () => { const n = clampCount(count, ys.count); setCount(String(n)); setYs({ count: n }); };
  const save = useMutation({
    mutationFn: (k: string) => api('/plans', { body: { grid_id: grid!.id, weights: effective(s.weights, grid!.available), weight_src: 'slider', yer_sec: JSON.parse(k) } }),
    onSuccess: (r, k) => { s.set({ planId: r.id, viewPlanId: null, selSeq: 0, trustJob: null }); setYs({ savedKey: k }); s.say(t('ys.saved', { code: r.code })); qc.invalidateQueries({ queryKey: ['plans'] }); },
  });
  const savedKey = ys.savedKey ?? '-';
  const pickCell = (i0: number) => {
    setSpotOn(true);
    if (!grid || !grid.inside[i0]) return;
    const i = grid ? snapCell(grid.id, i0) : i0;      // demo only: the nearest kare whose answers were recorded
    const m = grid.names[grid.mah[i] - 1] || '';
    setTarget(undefined);
    setYs({ cell: i, cellId: cellName(i, grid.nx), mahalle: m, gridId: grid.id });
    setSug(null); setPlace(null); setCardOpen(true); setWiOpen(false);
  };
  const useLevels = (levels: Levels) => { setYs({ levels }); s.set({ weights: levelWeights(levels), weightSrc: 'levels' }); };
  const setLevel = (k: string, v: Level) => useLevels({ ...shownLv, [k]: v });
  const reset = () => { setYs({ levels: null }); s.set({ weights: levelWeights(BALANCED), weightSrc: 'levels' }); s.say(t('imp.resetDone')); };
  // suggestions that are not in the balanced start's list for the same kare and radius (only when that list was fetched)
  const balancedKey = grid && cell != null ? JSON.stringify({ grid_id: grid.id, cell_id: String(cell), radius_m: ys.radius, count: ys.count, levels: BALANCED }) : '';
  const balanced: any = balancedKey ? qc.getQueryData(['yersec', s.district, s.windowRank, s.cellM, s.center, balancedKey]) : undefined;
  const r = body ? run.data : undefined;
  const S: any[] = r?.suggestions || [];
  const center = cell != null && grid ? cellLonLat(grid, cell) : null;
  const view = useMemo(() => (center ? boxAround(center, Math.max(1.2, ys.radius / 1000 * 1.35)) : grid?.bbox), [center?.join(','), ys.radius, grid?.bbox?.join(',')]);
  if (isLoading) return <p>{t('app.loading')}</p>;
  if (!grid || !sc) return <ErrorBox error={error} />;
  const w = s.weights;
  const we = effective(w, grid.available);
  const changed = balanced?.suggestions && S.length && !busy ? { n: S.length, k: S.filter(x => !balanced.suggestions.some((y: any) => y.cell === x.cell)).length } : undefined;
  // no kare chosen yet: the best places of the chosen window (score ≥ min_score, 300 m apart), computed here
  const top5 = cell == null ? topSpaced(sc, ys.count, grid.nx, grid.cellM / 1000, SPACING / 1000).filter(i => Math.round(sc[i]) >= (r?.min_score ?? 40))
    .map((i, q) => ({ rank: q + 1, cell: i, lonlat: cellLonLat(grid, i), score: Math.round(sc[i]), mahalle: grid.names[grid.mah[i] - 1] || '', cell_id: cellName(i, grid.nx) })) : [];
  const hereOf = cell == null ? undefined : (k: string) => { const q = CRITERIA.indexOf(k as any); return grid.available?.[q] === false ? null : grid.crit[q * grid.n + cell]; };
  const minScore: number = r?.min_score ?? 40;
  const spacing: number = r?.min_spacing_m ?? SPACING;
  const others = S.filter(x => !x.is_pick);
  const lim: Limits = r?.warn_limits ?? DEFAULT_LIMITS;
  const nW = { r: S.filter(x => worstOf(x.warnings) === 'r').length, o: S.filter(x => worstOf(x.warnings) === 'o').length };
  const nearest = others.length ? { rank: others[0].rank, dist: others[0].dist_m, cell: others[0].cell } : null;

  // the kare card: the server's answer when it is about this cell, otherwise the browser's own score
  const here = r?.cell?.index === cell ? r.cell : null;
  const score = cell == null ? 0 : here ? here.score : pointsOf(grid.crit, we, cell, grid.n);
  const pick = S[0]?.is_pick ? S[0] : null;
  const setupOf = (x: any) => (x?.charger ? (x.charger.road_m != null ? (x.wait_place ? `${cap(t('wait.' + x.wait_place.kind))} ${x.wait_place.dist_m} m ötede. ` : '') + setupLine(x.charger, x.facts)
    : t('ys.sum.setup', { w: x.wait_place ? `${t('wait.' + x.wait_place.kind)} ${x.wait_place.dist_m} m ötede; ` : '', t: x.charger.type, kw: x.charger.kw })) : null);
  const cap = (v: string) => v.charAt(0).toLocaleUpperCase('tr-TR') + v.slice(1);
  // the card shows a clicked suggestion when there is one (still in the list), else the chosen kare
  // looked up again on every render, so the card follows the sliders (score, warnings, places) like the list does
  const sx: any = sug ? (cell == null ? top5 : S).find(x => x.cell === sug.cell) ?? null : null;
  // "Neden burası?" (24 Dec): from the current weights, so it changes with every slider move
  const why = (i: number) => whyHere(grid.crit, we, i, grid.n, ys.levels ?? (custom ? null : shownLv), grid.available);
  const common = commonWarn(S.map(x => x.warnings));
  const shown: number | null = sx ? sx.cell : cell;
  const shownScore = sx ? sx.score : score;
  const shownMah = sx ? (sx.mahalle || '') : ys.mahalle;
  const shownId = sx ? sx.cell_id : ys.cellId;
  const card = shown == null ? null : cellCard({ mask: grid.mask[shown], el: !!grid.el[shown], score: shownScore, minScore, spacing, inList: sx ? !!sx.is_pick : !!pick,
    weakest: weakest(grid.crit, we, shown, grid.n), nearest: sx ? null : nearest, setup: setupOf(sx ?? pick) });
  const wi = !sx && card?.state === 'low' && wiOpen ? whatIf(grid.crit, we, cell!, grid.n, minScore, grid.available) : null;
  const best = wi?.[0]?.need != null ? wi[0] : null;
  const applyWi = (row: NonNullable<typeof best>) => {
    setYs({ levels: null });
    s.set({ weights: row.w!, weightSrc: 'slider' });
    s.say(t('ys.wi.applied', { c: t('crit.' + row.crit), b: pct(row.to!) }));
    setWiOpen(false);
  };
  const lonlat = sx ? sx.lonlat as [number, number] : center;
  const openSug = (x: any) => { zoomTo(x.lonlat); setSug(x); setPlace(null); setCardOpen(true); setWiOpen(false); };
  const cardPlaces = (sx ?? pick)?.places ?? null;
  // the facts around the pin the card shows: a suggestion's own, or the chosen kare's (from the same POST /yer-sec)
  const shownFacts: Facts | null = sx ? (sx.facts ?? null) : (here?.facts ?? null);
  const shownWarns: Warn[] | undefined = (sx ?? pick)?.warnings;
  const ctxOf = (i: number | null): Ctx | undefined => { if (i == null) return undefined; const y = why(i); return { keep: y.support ?? undefined, drop: y.weakKey ?? undefined }; };
  const tkgm = lonlat ? `https://parselsorgu.tkgm.gov.tr/#ara/cografi/${lonlat[1].toFixed(6)}/${lonlat[0].toFixed(6)}` : '';
  const goNearest = () => { const x = nearest && S.find(y => y.cell === nearest.cell); if (x) openSug(x); };
  const top = !r || cell == null ? null : r.status !== 'ok' ? null
    : pick ? t('ys.top.pick', { c: ys.cellId, n: others.length })
      : card?.state === 'low' ? t('ys.top.low', { c: ys.cellId, s: score, m: minScore, n: others.length })
        : t('ys.top.out', { c: ys.cellId, why: t('ys.top.why.out'), n: others.length });
  const radiusText = radiusSentences(ys.radius, ys.count, minScore, spacing, r && r.status ? others.length : undefined);

  return (
    <div className="vscreen ys">
      <h1 className="sr-only">{t('ys.title')}</h1>
      <MapView bbox={view as any} grid={grid} values={sc} selected={cell} onCell={pickCell} focus={focus} goTo={target} pad={pad}
        onPin={n => { const x = cell == null ? top5[n] : S[n]; if (x) openSug(x); }} layers={['stations']} height="100%" buildingsOn={false}
        cellLabel={i => grid.mask[i] ? t('uyg.cellMasked', { name: cellName(i, grid.nx), why: t('mask.' + grid.mask[i]) }) : t('uyg.cell', { name: cellName(i, grid.nx), score: Math.round(sc[i]) })}
        circles={center ? [{ lonlat: center, km: ys.radius / 1000 }] : []} place={cardOpen ? place : null}
        rings={(cell == null ? top5 : S).map(x => ({ lonlat: x.lonlat, km: SPACING / 2000 }))} spot={spotOn && cell != null ? S.map(x => ({ lonlat: x.lonlat, km: SPACING / 2000 })) : []}
        lines={center ? S.map(x => [center, x.lonlat] as [[number, number], [number, number]]) : []}
        pins={cell == null ? top5.map(x => ({ lonlat: x.lonlat, kind: 'sug' as const, label: String(x.rank) })) : S.map(x => ({ lonlat: x.lonlat, kind: (passes(wf, x.warnings) ? 'sug' : 'dim') as 'sug' | 'dim', label: String(x.rank),
          warn: (m => m && { ...m, corner: cornerOf(x.lonlat, S.filter(y => y !== x).map(y => y.lonlat)), name: pinName(x.rank, x.warnings) })(markOf(x.warnings)) }))} />

      {leftOff && <button className="fp fp-show" onClick={flipLeft}>{t('ys.title')} »</button>}
      {!leftOff && <aside className="fp fp-left ys-left" aria-label={t('panel.choices')}>
        <div className="fp-head"><h2>{t('ys.title')}</h2><button className="link" onClick={flipLeft}>{t('veri.hidePanel')}</button></div>

        <h3><span className="num">1</span>{t('ys.n1win')}</h3>
        <label htmlFor="ysw" className="sr-only">{t('ys.n1win')}</label>
        <select id="ysw" value={s.center ? 'c' : s.windowRank} onChange={e => e.target.value !== 'c' && toWindow(+e.target.value)}>
          {s.center && <option value="c" disabled>{t('ys.winOwn')}</option>}
          {wins.map((w: any) => <option key={w.rank} value={w.rank}>{w.rank + 1}. {w.label} (≈ {nf(w.pop || 0)} kişi)</option>)}
        </select>
        <p className="hint">{cell == null ? t('ys.winHint') : t('ys.winHintCell', { c: ys.cellId })}</p>
        {cell != null && <div className="row wrap">
          {!cardOpen && <button className="link" onClick={() => setCardOpen(true)}>{t('ys.cellTitle', { m: ys.mahalle ? ys.mahalle + ' · ' : '', c: ys.cellId })} · {score} →</button>}
          <button className="link" onClick={() => { setYs({ cell: null, cellId: '', mahalle: '' }); setTarget(undefined); setSpotOn(false); }}>{t('ys.clearCell')}</button></div>}

        <div className="ys-box">
          <h3><span className="num">2</span>{t('ys.n2')}</h3>
          <div className="headrow"><span>{t('ys.radius')}</span>
            <label className="inline">{t('ys.count')} <input type="number" className="count" inputMode="numeric" min={1} max={MAX_COUNT} value={count}
              onChange={e => typeCount(e.target.value)} onBlur={fixCount} onKeyDown={e => { if (e.key === 'Enter') fixCount(); }} /></label></div>
          <div className="seg wide" role="radiogroup" aria-label={t('ys.radius')}>{RADII.map(m => (
            <button key={m} role="radio" aria-checked={ys.radius === m} onClick={() => setYs({ radius: m })}>{kmText(m)}</button>))}</div>
          <p className="hint say" aria-live="polite">{radiusText.map((x, n) => <span key={n} className={n === 2 ? 'warnline' : ''}>{x} </span>)}</p>
        </div>

        <div className="ys-box">
          <Importance levels={shownLv} weights={w} custom={custom} onLevel={setLevel} onPreset={useLevels} onReset={reset} here={hereOf} changed={changed} />
        </div>
      </aside>}

      {card && cardOpen && <section className={'fp ys-pop ' + card.state + (leftOff ? ' noleft' : '')} aria-label={sx ? t('ys.sugCard', { r: sx.rank }) : t('ys.cellTitle', { m: '', c: ys.cellId })} aria-live="polite">
        <div className="headrow"><div>{sx && <span className="cap">{t('ys.sugCard', { r: sx.rank })}{sx.dist_m != null && ' · ' + t('ys.row', { d: sx.dist_m })}</span>}
          <b className="mah">{shownMah || shownId}</b><br /><span className="hint">Kare {shownId} · {grid.cellM} × {grid.cellM} m</span></div>
          <div className="r"><span className={'score ' + card.state}>{card.state === 'out' ? '—' : shownScore}</span><br /><span className="hint">{t('ys.scoreOf')}</span></div>
          <button className="x" aria-label={t('ys.close')} onClick={() => { setCardOpen(false); setSug(null); setPlace(null); }}>×</button></div>
        <span className={'pill st-' + card.state}>{card.badge}</span>
        {(card.state === 'ok' || card.state === 'low') && !wi && shown != null && (y => (y.why || card.state === 'low') && <div className="whyhere">
          <b>{t(card.state === 'ok' ? 'ys.wh.title' : 'ys.wn.title')}</b> {card.state === 'ok' ? <>{y.why}{y.weak && <> {y.weak}</>}</> : card.summary}
          {shownFacts && <EnvLines show={showPlace} lines={envLines(shownFacts, { lim, warns: shownWarns, pts: y.pts })} />}</div>)(why(shown))}
        {(sx ?? pick)?.warnings && <PlaceLinks places={cardPlaces} show={showPlace}><WarnList ws={(sx ?? pick).warnings} lim={lim} facts={shownFacts} ctx={ctxOf(shown)} /></PlaceLinks>}
        {!wi && <>
          <PlaceLinks places={cardPlaces} show={showPlace}>
          {card.state !== 'low' && <p className="sumline"><Linked text={card.summary} /></p>}
          <ul className="cklist">{card.checks.map((c, n) => <li key={n} className={c.ok == null ? 'na' : c.ok ? 'ok' : 'bad'}>
            <i aria-hidden="true">{c.ok == null ? '–' : c.ok ? '✓' : '✕'}</i><span><b>{c.text.split('. ')[0]}.</b> <Linked text={c.text.split('. ').slice(1).join('. ')} /></span></li>)}</ul>
          {place && <p className="hint placebar">{t('pl.shown', { l: place.label, d: place.dist })} <button className="link small" onClick={() => setPlace(null)}>{t('pl.hide')}</button></p>}
          </PlaceLinks>
          <div className="todo"><b>{card.state === 'ok' ? '' : t('ys.todo') + ' '}</b>{card.todo}</div>
          <div className="row wrap">
            {sx && cell != null && <button className="btn" onClick={() => { setSug(null); if (center) zoomTo(center); }}>{t('ys.btn.backToCell', { c: ys.cellId })}</button>}
            {card.state === 'low' && <button className="btn blue" onClick={() => setWiOpen(true)}>{t('ys.btn.whatIf')}</button>}
            {card.state === 'low' && nearest && <button className="btn" onClick={goNearest}>{t('ys.btn.nearest')}</button>}
            {card.state === 'out' && nearest && <button className="btn" onClick={goNearest}>{t('ys.btn.nearestOk')}</button>}
            {card.state === 'ok' && tkgm && <a className="btn" href={tkgm} target="_blank" rel="noopener noreferrer">{t('ys.btn.tkgm')}</a>}
          </div>
        </>}
        {wi && <div className="whatif">
          <h3>{t('ys.wi.title')}</h3>
          <p className="okbox">{best ? t('ys.wi.best', { c: t('crit.' + best.crit), a: pct(best.from), b: pct(best.to!), s: score, m: minScore }) : t('ys.wi.none', { m: minScore })}</p>
          <span className="cap">{t('ys.wi.table')}</span>
          {/* "witbl", not "wi": .wi is the warning icon (15 px wide), which squeezed this table into one narrow column */}
          <table className="tbl witbl"><thead><tr><th>{t('ys.wi.thCrit')}</th><th className="r">{t('ys.wi.thImp')}</th><th className="r">{t('ys.wi.thNeed')}</th></tr></thead>
            <tbody>{wi.map((x, n) => <tr key={x.crit} className={n === 0 && x.need != null ? 'best' : x.need == null ? 'none' : ''}>
            <td><i className="dot" style={{ background: color[x.crit] }} />{t('crit.' + x.crit)}{n === 0 && x.need != null && <span className="tag">{t('ys.wi.minTag')}</span>}</td>
            <td className="r">{x.need != null ? `${pct(x.from)} → ${pct(x.to!)}` : '—'}</td>
            <td className={'r ' + (x.need != null ? 'ok' : 'bad')}>{x.need != null ? <b>+{x.need}</b> : <span className="nope">{t('ys.wi.noRoomShort')}</span>}</td></tr>)}</tbody></table>
          <p className="hint">{t('ys.wi.note')}</p>
          <div className="row wrap">{best && <button className="btn blue" onClick={() => applyWi(best)}>{t('ys.wi.apply', { c: t('crit.' + best.crit), b: pct(best.to!) })}</button>}
            <button className="btn" onClick={() => setWiOpen(false)}>{t('ys.btn.back')}</button></div>
        </div>}
      </section>}

      <div className={'fp ys-legend' + (leftOff ? ' noleft' : '')}><b>{t('ys.legend.score')}</b><span className="ramp">{SCORE_RAMP.map(c => <i key={c} style={{ background: c }} />)}</span>
        <span className="sw"><i className="dot" style={{ background: '#1F3A8A' }} />{t('ys.legend.sug')}</span>
        <span className="sw"><i className="box" />{t('ys.legend.cell')}</span>
        <span className="sw"><i className="ring" />{t('ys.legend.ring')}</span>
        <span className="sw"><i className="wtri r" aria-hidden="true">!</i>{t('warn.legend.r')}</span>
        <span className="sw"><i className="wtri o" aria-hidden="true">!</i>{t('warn.legend.o')}</span>
        <span className="sw"><i className="wtri u" aria-hidden="true">?</i>{t('warn.legend.u')}</span></div>

      {rightOff && <button className="fp fp-show fp-show-right" onClick={flipRight}>« {cell == null ? t('ys.bestTitle', { n: top5.length }) : t('ys.list2', { n: S.length })}</button>}
      {!rightOff && <aside className="fp ys-right" aria-label={t('panel.suggestions')}>
        <div className="fp-head"><h2>{cell == null ? t('ys.bestTitle', { n: top5.length }) : t('ys.list2', { n: S.length })}</h2><button className="link" onClick={flipRight}>{t('panel.hideRight')}</button></div>
        <ErrorBox error={run.error} />
        {r?.status === 'empty' && <p className="warn">{r.reason}</p>}
        {top && <p className={pick ? 'okbox' : 'warn'}>{top}</p>}
        {S.length > 0 && <div className="wfilter" role="radiogroup" aria-label={t('warn.filter')}>{(['all', 'r', 'o', 'ok'] as const).map(k => (
          <button key={k} role="radio" aria-checked={wf === k} className="chipbtn" onClick={() => setWf(k)}>{t('warn.f.' + k)}
            {k !== 'all' && ` ${k === 'ok' ? S.length - nW.r - nW.o : nW[k]}`}</button>))}</div>}
        {cell != null && common && <p className="hint commonwarn"><i className="wi u" aria-hidden="true">?</i> {t('warn.common', { m: lim.trafo_search_m.toLocaleString('tr-TR') })}</p>}
        {cell != null && <ol className={busy ? 'sugs busy' : 'sugs'} aria-busy={busy}>{S.filter(x => passes(wf, x.warnings)).map(x => <li key={x.rank}><button className={'sug' + (sx?.cell === x.cell ? ' on' : '')} aria-current={sx?.cell === x.cell} onClick={() => openSug(x)}>
          <span className="badge">{x.rank}</span>
          <span className="body"><b>{x.mahalle || x.cell_id}</b>{x.is_pick && <span className="pill pickb">{t('ys.pick')}</span>}<br />
            <span className="hint">{t('ys.row', { d: x.dist_m })} · <b className={x.charger.type === 'DC' ? 'dc' : 'ac'}>{x.charger.type} {x.charger.kw} kW</b> · {x.wait_place ? `${t('wait.' + x.wait_place.kind)} ${x.wait_place.dist_m} m` : t('ys.wait.none')}
              {x.places?.trafo?.dist_m != null && <> · {t('ys.rowTrafo', { d: metres(x.places.trafo.dist_m) })}</>}</span>
            <span className="why"><b>{t('ys.wh.title')}</b> {why(x.cell).why}</span>
            <WarnList ws={x.warnings} lim={lim} skip={common} facts={x.facts} ctx={ctxOf(x.cell)} /></span>
          <span className="score">{x.score}</span></button></li>)}</ol>}
        {S.length > 0 && !S.some(x => passes(wf, x.warnings)) && <p className="hint">{t('warn.noMatch')}</p>}
        {cell == null && <>
          <p className="okbox">{top5.length ? t('ys.bestTop', { n: top5.length }) : t('ys.bestNone', { m: minScore })}</p>
          <ol className="sugs">{top5.map(x => <li key={x.rank}><button className={'sug' + (sx?.cell === x.cell ? ' on' : '')} aria-current={sx?.cell === x.cell} onClick={() => openSug(x)}>
            <span className="badge">{x.rank}</span>
            <span className="body"><b>{x.mahalle || x.cell_id}</b><br /><span className="hint">Kare {x.cell_id}</span>
              <span className="why"><b>{t('ys.wh.title')}</b> {why(x.cell).why}</span></span>
            <span className="score">{x.score}</span></button>
            <button className="link small" onClick={() => pickCell(x.cell)}>{t('ys.bestPick')}</button></li>)}</ol></>}
        <div className="foot">
          <button className="btn" disabled={!S.length || busy || save.isPending || savedKey === key} onClick={() => save.mutate(key)}>{t('ys.save')}</button>
          <a className={'btn green grow' + (savedKey === key ? '' : ' off')} aria-disabled={savedKey !== key} href="#gerekce"
            onClick={e => { if (savedKey !== key) e.preventDefault(); else s.set({ selSeq: 0 }); }}>{t('ys.toCard')}</a>
        </div>
        <ErrorBox error={save.error} />
      </aside>}
    </div>
  );
}
