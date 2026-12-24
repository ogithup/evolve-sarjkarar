import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { ErrorBox } from '../components/ui';
import { RentBox, SocioBox, sesOf, useDistrictName, useSes } from '../components/Socio';
import { t } from '../i18n';
import { CRITERIA } from '../lib/criteria';
import { cellLonLat, cellName, effective, useCriteria, useGrid, useGroup, useScores } from '../lib/hooks';
import { LEVELS, MAX_COUNT, clampCount, levelWeights, levelsFromWeights, pct } from '../lib/levels';
import { keepsGrid } from '../lib/area';
import { usePanel } from '../lib/panels';
import { cellCard, kmText, levelSentence, pointsOf, radiusSentences, weakest, whatIf } from '../lib/sentences';
import { useDebounced } from '../lib/useDebounced';
import { DEFAULT_LIMITS, cornerOf, markOf, passes, pinName, warnSentence, worstOf, type Limits, type WarnFilter } from '../lib/warnings';
import { boxAround } from '../lib/geo';
import MapView, { SCORE_RAMP } from '../map/MapView';
import { useApp, type Level } from '../store/app';

const RADII = [500, 1000, 2000];

/** The worst mark and one sentence per warning under a suggestion row (draft 24 Dec). */
export function WarnList(p: { ws?: any[]; lim: Limits }) {
  if (!p.ws) return null;
  if (!p.ws.length) return <span className="wl hint"><i className="wi ok" aria-hidden="true">✓</i>{t('warn.ok')}</span>;
  // spans, not a list: the rows are buttons, which hold phrasing content only
  return <span className="wlist">{p.ws.map((w, n) => <span key={n} className={'wli ' + w.level}><i className={'wi ' + w.level} aria-hidden="true">!</i>
    <span><span className="sr-only">{t(w.level === 'r' ? 'warn.legend.r' : 'warn.legend.o')}: </span>{warnSentence(w, p.lim)}</span></span>)}</span>;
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
  const group = useGroup();
  const sesHere = sesOf(useSes().data, useDistrictName());
  const [leftOff, flipLeft] = usePanel('yersec.left');
  const [rightOff, flipRight] = usePanel('yersec.right');
  const [pad] = useState(() => (wide() ? { top: 70, bottom: 60, left: 380, right: 400 } : { top: 20, bottom: 20, left: 20, right: 20 }));
  const [q, setQ] = useState(ys.cellId);
  const [focus, setFocus] = useState<{ i: number; k: number } | undefined>();
  const [cardOpen, setCardOpen] = useState(true);
  const [wiOpen, setWiOpen] = useState(false);
  const [wf, setWf] = useState<WarnFilter>('all');
  // a district, window or size change clears the cell (#91), so a new grid id here means only its data
  // changed (ignored stations, neighbourhood source): the chosen cell is the same place and stays (#90)
  const cell = ys.cell != null && grid && ys.gridId != null && ys.cell < grid.n ? ys.cell : null;
  useEffect(() => { if (grid && cell != null && ys.gridId !== grid.id) setYs({ gridId: grid.id }); }, [grid?.id, cell]);

  const search = useQuery({ queryKey: ['cellsearch', grid?.id, q], enabled: !!grid && q.trim().length >= 2 && q !== ys.cellId,
    queryFn: () => api(`/cells/search?grid_id=${encodeURIComponent(grid!.id)}&q=${encodeURIComponent(q.trim())}`) });

  const body = grid && cell != null ? { grid_id: grid.id, cell_id: String(cell), radius_m: ys.radius, count: ys.count,
    ...(ys.levels ? { levels: ys.levels } : { weights: effective(s.weights, grid.available) }) } : null;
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
    mutationFn: (k: string) => api('/plans', { body: { grid_id: grid!.id, weights: effective(s.weights, grid!.available), weight_src: ys.levels ? 'slider' : 'ahp', yer_sec: JSON.parse(k) } }),
    onSuccess: (r, k) => { s.set({ planId: r.id, selSeq: 0, trustJob: null }); setYs({ savedKey: k }); s.say(t('ys.saved', { code: r.code })); qc.invalidateQueries({ queryKey: ['plans'] }); },
  });
  const savedKey = ys.savedKey ?? '';
  const pickCell = (i: number) => {
    if (!grid || !grid.inside[i]) return;
    const m = grid.names[grid.mah[i] - 1] || '';
    setYs({ cell: i, cellId: cellName(i, grid.nx), mahalle: m, gridId: grid.id });
    setQ(cellName(i, grid.nx));
    setCardOpen(true); setWiOpen(false);
  };
  const setLevel = (k: string, v: Level) => {
    const base = ys.levels ?? levelsFromWeights(s.weights);
    const levels = { ...base, [k]: v };
    setYs({ levels });
    s.set({ weights: levelWeights(levels), weightSrc: 'levels' });
  };
  const custom = !!ys.levels || s.weightSrc !== 'ahp';
  const reset = () => { setYs({ levels: null }); if (group.data) s.set({ weights: group.data.weights, weightSrc: 'ahp' }); s.say(t('ys.resetDone')); };
  const r = body ? run.data : undefined;
  const S: any[] = r?.suggestions || [];
  const center = cell != null && grid ? cellLonLat(grid, cell) : null;
  const view = useMemo(() => (center ? boxAround(center, Math.max(1.2, ys.radius / 1000 * 1.35)) : grid?.bbox), [center?.join(','), ys.radius, grid?.bbox?.join(',')]);
  if (isLoading) return <p>{t('app.loading')}</p>;
  if (!grid || !sc) return <ErrorBox error={error} />;
  const w = s.weights;
  const we = effective(w, grid.available);
  const shown = ys.levels ?? levelsFromWeights(w);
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
  const setup = pick ? t('ys.sum.setup', { w: pick.wait_place ? `${t('wait.' + pick.wait_place.kind)} ${pick.wait_place.dist_m} m ötede; ` : '', t: pick.charger.type, kw: pick.charger.kw }) : null;
  const card = cell == null ? null : cellCard({ mask: grid.mask[cell], el: !!grid.el[cell], score, minScore, spacing, inList: !!pick,
    weakest: weakest(grid.crit, we, cell, grid.n), nearest, setup });
  const wi = card?.state === 'low' && wiOpen ? whatIf(grid.crit, we, cell!, grid.n, minScore, grid.available) : null;
  const best = wi?.[0]?.need != null ? wi[0] : null;
  const applyWi = (row: NonNullable<typeof best>) => {
    setYs({ levels: null });
    s.set({ weights: row.w!, weightSrc: 'slider' });
    s.say(t('ys.wi.applied', { c: t('crit.' + row.crit), b: pct(row.to!) }));
    setWiOpen(false);
  };
  const lonlat = center;
  const tkgm = lonlat ? `https://parselsorgu.tkgm.gov.tr/#ara/cografi/${lonlat[1].toFixed(6)}/${lonlat[0].toFixed(6)}` : '';
  const goNearest = () => { if (nearest) setFocus({ i: nearest.cell, k: Date.now() }); };
  const top = !r || cell == null ? null : r.status !== 'ok' ? null
    : pick ? t('ys.top.pick', { c: ys.cellId, n: others.length })
      : card?.state === 'low' ? t('ys.top.low', { c: ys.cellId, s: score, m: minScore, n: others.length })
        : t('ys.top.out', { c: ys.cellId, why: t('ys.top.why.out'), n: others.length });
  const radiusText = radiusSentences(ys.radius, ys.count, minScore, spacing, r && r.status ? others.length : undefined);

  return (
    <div className="vscreen ys">
      <h1 className="sr-only">{t('ys.title')}</h1>
      <MapView bbox={view as any} grid={grid} values={sc} selected={cell} onCell={pickCell} focus={focus} layers={['stations']} height="100%" pad={pad} buildingsOn={false}
        cellLabel={i => grid.mask[i] ? t('uyg.cellMasked', { name: cellName(i, grid.nx), why: t('mask.' + grid.mask[i]) }) : t('uyg.cell', { name: cellName(i, grid.nx), score: Math.round(sc[i]) })}
        circles={center ? [{ lonlat: center, km: ys.radius / 1000 }] : []}
        rings={S.map(x => ({ lonlat: x.lonlat, km: SPACING / 2000 }))} spot={S.map(x => ({ lonlat: x.lonlat, km: SPACING / 2000 }))}
        lines={center ? S.map(x => [center, x.lonlat] as [[number, number], [number, number]]) : []}
        pins={S.map(x => ({ lonlat: x.lonlat, kind: (passes(wf, x.warnings) ? 'sug' : 'dim') as 'sug' | 'dim', label: String(x.rank),
          warn: (m => m && { ...m, corner: cornerOf(x.lonlat, S.filter(y => y !== x).map(y => y.lonlat)), name: pinName(x.rank, x.warnings) })(markOf(x.warnings)) }))} />

      {leftOff && <button className="fp fp-show" onClick={flipLeft}>{t('ys.title')} »</button>}
      {!leftOff && <aside className="fp fp-left ys-left" aria-label={t('panel.choices')}>
        <div className="fp-head"><h2>{t('ys.title')}</h2><button className="link" onClick={flipLeft}>{t('veri.hidePanel')}</button></div>

        <h3><span className="num">1</span>{t('ys.n1')}</h3>
        <label htmlFor="cellq" className="sr-only">{t('ys.search')}</label>
        <input id="cellq" type="search" placeholder={t('ys.searchPh')} value={q} onChange={e => setQ(e.target.value)} aria-describedby="cellqh" />
        <p className="hint" id="cellqh">{t('ys.searchHint')}</p>
        {search.data && q !== ys.cellId && <ul className="hits">{search.data.length ? search.data.map((h: any) => (
          <li key={h.cell}><button className="link" onClick={() => { pickCell(h.cell); setFocus({ i: h.cell, k: Date.now() }); }}>{h.cell_id} · {h.mahalle}</button></li>))
          : <li className="hint">{t('ys.noHit')}</li>}</ul>}
        {cell != null && !cardOpen && <button className="link" onClick={() => setCardOpen(true)}>{t('ys.cellTitle', { m: ys.mahalle ? ys.mahalle + ' · ' : '', c: ys.cellId })} · {score} →</button>}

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
          <div className="headrow"><h3><span className="num">3</span>{t('ys.n3')}</h3>
            <button className="link" onClick={reset} disabled={!custom}>{t('ys.default')}</button></div>
          <p className="hint">{custom ? t('ys.pctHint') : t('ys.defaultHint') + ' ' + t('ys.pctHint')}</p>
          <ul className="lvlist">{CRITERIA.map((k, n) => { const ls = levelSentence(k, shown[k]); return <li key={k}>
            <div className="headrow"><span><i className="dot" style={{ background: color[k] }} /> {t('crit.' + k)}</span><b className="pct">{pct(w[n])}</b></div>
            <input type="range" className={ys.levels ? 'lv' : 'lv auto'} min={0} max={LEVELS.length - 1} step={1}
              value={LEVELS.indexOf(shown[k])} aria-label={t('crit.' + k)} aria-valuetext={`${t('crit.' + k)}: ${t('ys.lv.' + shown[k])}`}
              onChange={e => setLevel(k, LEVELS[+e.target.value])} />
            <p className="lvsay"><b>{ls.lead}</b> {ls.text}</p>
          </li>; })}</ul>
        </div>

        <details className="socioacc">
          <summary>{t('socio.summary')}{sesHere && <span className="hint"> · {t('socio.summaryOf', { d: sesHere.district, v: sesHere.score.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) })}</span>}</summary>
          <div><p className="hint">{t('socio.whyNoSlider')}</p><SocioBox /><RentBox /></div>
        </details>
        {cell == null && <p className="hint">{t('ys.pickFirst')}</p>}
      </aside>}

      {card && cardOpen && <section className={'fp ys-pop ' + card.state + (leftOff ? ' noleft' : '')} aria-label={t('ys.cellTitle', { m: '', c: ys.cellId })} aria-live="polite">
        <div className="headrow"><div><b className="mah">{ys.mahalle || ys.cellId}</b><br /><span className="hint">Kare {ys.cellId} · {grid.cellM} × {grid.cellM} m</span></div>
          <div className="r"><span className={'score ' + card.state}>{card.state === 'out' ? '—' : score}</span><br /><span className="hint">{t('ys.scoreOf')}</span></div>
          <button className="x" aria-label={t('ys.close')} onClick={() => setCardOpen(false)}>×</button></div>
        <span className={'pill st-' + card.state}>{card.badge}</span>
        {!wi && <>
          <p className="sumline">{card.summary}</p>
          <ul className="cklist">{card.checks.map((c, n) => <li key={n} className={c.ok == null ? 'na' : c.ok ? 'ok' : 'bad'}>
            <i aria-hidden="true">{c.ok == null ? '–' : c.ok ? '✓' : '✕'}</i><span><b>{c.text.split('. ')[0]}.</b> {c.text.split('. ').slice(1).join('. ')}</span></li>)}</ul>
          <div className="todo"><b>{card.state === 'ok' ? '' : t('ys.todo') + ' '}</b>{card.todo}</div>
          <div className="row wrap">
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
          <table className="tbl wi"><tbody>{wi.map((x, n) => <tr key={x.crit} className={n === 0 && x.need != null ? 'best' : ''}>
            <td><i className="dot" style={{ background: color[x.crit] }} /> {t('crit.' + x.crit)}{n === 0 && x.need != null ? <span className="hint"> · {t('ys.wi.minTag')}</span> : x.need == null ? <span className="hint"> · {t('ys.wi.noRoom')}</span> : null}</td>
            <td className="r">{x.need != null ? `${pct(x.from)} → ${pct(x.to!)}` : '—'}</td>
            <td className={'r ' + (x.need != null ? 'ok' : 'bad')}><b>{x.need != null ? '+' + x.need : '30+'}</b></td></tr>)}</tbody></table>
          <p className="hint">{t('ys.wi.note')}</p>
          <div className="row wrap">{best && <button className="btn blue" onClick={() => applyWi(best)}>{t('ys.wi.apply', { c: t('crit.' + best.crit), b: pct(best.to!) })}</button>}
            <button className="btn" onClick={() => setWiOpen(false)}>{t('ys.btn.back')}</button></div>
        </div>}
      </section>}

      <div className={'fp ys-legend' + (leftOff ? ' noleft' : '')}><b>{t('ys.legend.score')}</b><span className="ramp">{SCORE_RAMP.map(c => <i key={c} style={{ background: c }} />)}</span>
        <span className="sw"><i className="dot" style={{ background: '#1F3A8A' }} />{t('ys.legend.sug')}</span>
        <span className="sw"><i className="box" />{t('ys.legend.cell')}</span>
        <span className="sw"><i className="ring" />{t('ys.legend.ring')}</span>
        <span className="sw"><i className="wi r" aria-hidden="true">!</i>{t('warn.legend.r')}</span>
        <span className="sw"><i className="wi o" aria-hidden="true">!</i>{t('warn.legend.o')}</span></div>

      {rightOff && <button className="fp fp-show fp-show-right" onClick={flipRight}>« {t('ys.list2', { n: S.length })}</button>}
      {!rightOff && <aside className="fp ys-right" aria-label={t('panel.suggestions')}>
        <div className="fp-head"><h2>{t('ys.list2', { n: S.length })}</h2><button className="link" onClick={flipRight}>{t('panel.hideRight')}</button></div>
        <ErrorBox error={run.error} />
        {r?.status === 'empty' && <p className="warn">{r.reason}</p>}
        {top && <p className={pick ? 'okbox' : 'warn'}>{top}</p>}
        {S.length > 0 && <div className="wfilter" role="radiogroup" aria-label={t('warn.filter')}>{(['all', 'r', 'o', 'ok'] as const).map(k => (
          <button key={k} role="radio" aria-checked={wf === k} className="chipbtn" onClick={() => setWf(k)}>{t('warn.f.' + k)}
            {k !== 'all' && ` ${k === 'ok' ? S.length - nW.r - nW.o : nW[k]}`}</button>))}</div>}
        <ol className={busy ? 'sugs busy' : 'sugs'} aria-busy={busy}>{S.filter(x => passes(wf, x.warnings)).map(x => <li key={x.rank}><button className="sug" onClick={() => setFocus({ i: x.cell, k: Date.now() })}>
          <span className="badge">{x.rank}</span>
          <span className="body"><b>{x.mahalle || x.cell_id}</b>{x.is_pick && <span className="pill pickb">{t('ys.pick')}</span>}<br />
            <span className="hint">{t('ys.row', { d: x.dist_m })} · <b className={x.charger.type === 'DC' ? 'dc' : 'ac'}>{x.charger.type} {x.charger.kw} kW</b> · {x.wait_place ? `${t('wait.' + x.wait_place.kind)} ${x.wait_place.dist_m} m` : t('ys.wait.none')}</span>
            <WarnList ws={x.warnings} lim={lim} /></span>
          <span className="score">{x.score}</span></button></li>)}</ol>
        {S.length > 0 && !S.some(x => passes(wf, x.warnings)) && <p className="hint">{t('warn.noMatch')}</p>}
        {cell == null && <p className="hint">{t('ys.pickFirst')}</p>}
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
