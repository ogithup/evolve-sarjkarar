import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { Bar, Card, ErrorBox, Legend, Slider } from '../components/ui';
import { t } from '../i18n';
import { ahp, matOf, PAIRS, worstPair } from '../lib/ahp';
import { cellLonLat, cellName, useGrid, useGroup } from '../lib/hooks';
import { onlyEligible } from '../lib/layers';
import { f32, normalize } from '../lib/score';
import MapView from '../map/MapView';
import { ExpertTable } from '../components/Experts';
import { useApp, W0 } from '../store/app';

const CR = ['trafik', 'nufus', 'market', 'anayol', 'elektrik', 'rakip', 'arsa'];
const APPROX = new Set(['trafik', 'elektrik', 'arsa']);
const cname = (k: number) => t('crit.' + CR[k]) + (APPROX.has(CR[k]) ? ' ≈' : '');
const SAATY = [1, 3, 5, 7, 9];
const pct = (v: number) => '%' + (v * 100).toFixed(1).replace('.', ',');

function Weights(p: { w: number[]; ranges?: [number, number][] }) {
  const order = p.w.map((v, k) => k).sort((x, y) => p.w[y] - p.w[x]);   // largest first, as the demo's bars
  return <table className="tbl"><tbody>{order.map(k => [p.w[k], k] as [number, number]).map(([v, k]) => <tr key={k}><td>{cname(k)}</td><td style={{ width: '45%' }}><Bar value={v} max={0.5} /></td><td>{pct(v)}</td>
    {p.ranges && p.ranges[k] && <td className="hint">{t('onem.range')} {pct(p.ranges[k][0])}–{pct(p.ranges[k][1])}</td>}</tr>)}</tbody></table>;
}

function AhpForm(p: { expert: any; canEdit: boolean; onSaved: () => void }) {
  const [pv, setPv] = useState<number[]>(p.expert.pairs || new Array(21).fill(0));
  useEffect(() => setPv(p.expert.pairs || new Array(21).fill(0)), [p.expert.id]);
  const [bad, setBad] = useState<number | null>(null);
  const { w, cr } = ahp(matOf(pv));
  const wp = PAIRS[worstPair(pv)];
  const save = useMutation({ mutationFn: () => api(`/experts/${p.expert.id}/answers`, { method: 'PUT', body: { pairs: pv } }), onSuccess: p.onSaved });
  return (
    <div>
      <p><b>{p.expert.label}</b> {p.expert.is_synthetic && <span className="tag">{t('onem.synthetic')}</span>} <span className="hint">{p.expert.profile}</span></p>
      <div className="pairs" role="group" aria-label={t('onem.pairs')} tabIndex={0}>{PAIRS.map(([i, j], q) => (
        <div key={q} role="group" aria-label={t('onem.pairQ', { a: cname(i), b: cname(j) })} className={'pair' + (bad === q ? ' bad' : '')} id={'pair' + q}>
          <span className="l">{cname(i)}</span>
          <span className="scale">{[-4, -3, -2, -1, 0, 1, 2, 3, 4].map(v => (
            <button key={v} type="button" disabled={!p.canEdit} aria-pressed={pv[q] === v}
              aria-label={v === 0 ? t('onem.equal') : (v < 0 ? cname(i) : cname(j)) + ' ' + SAATY[Math.abs(v)] + ' kat önemli'}
              onClick={() => setPv(pv.map((x, r) => (r === q ? v : x)))}>{SAATY[Math.abs(v)]}</button>))}</span>
          <span className="r">{cname(j)}</span>
        </div>))}</div>
      <p className="hint">{t('onem.scaleHint')}</p>
      <p>{t('onem.cr')}: <b>{cr.toFixed(3).replace('.', ',')}</b> {cr < 0.1 ? <span className="ok">{t('onem.crOk')}</span> : <span className="bad">{t('onem.crBad')}</span>}</p>
      {cr >= 0.1 && <p className="warn">{t('onem.worst', { a: cname(wp[0]), b: cname(wp[1]) })} <button className="link" onClick={() => { const q = worstPair(pv); setBad(q); document.getElementById('pair' + q)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }}>{t('onem.show')}</button></p>}
      <Weights w={w} />
      {p.canEdit && <button className="btn primary" onClick={() => save.mutate()}>{t('onem.saveAnswers')}</button>}
      <ErrorBox error={save.error} />
    </div>
  );
}

/** The demo's group view: which of the experts gave which answer to each question (letters A, B, C), read only. */
function GroupPairs(p: { experts: any[] }) {
  const ex = p.experts.filter(e => e.pairs);
  return <div>
    <p className="hint">{t('onem.groupHint')}</p>
    <div className="pairs" role="group" aria-label={t('onem.pairs')} tabIndex={0}>{PAIRS.map(([i, j], q) => (
      <div key={q} className="pair" role="group" aria-label={t('onem.pairQ', { a: cname(i), b: cname(j) })}>
        <span className="l">{cname(i)}</span>
        <span className="scale">{[-4, -3, -2, -1, 0, 1, 2, 3, 4].map(v => {
          const who = ex.map((e, n) => (e.pairs[q] === v ? 'ABCDEFGH'[n] : '')).join('');
          return <button key={v} type="button" disabled className={who ? 'has' : ''}>{who || SAATY[Math.abs(v)]}</button>;
        })}</span>
        <span className="r">{cname(j)}</span>
      </div>))}</div>
  </div>;
}

function Learn() {
  const { grid } = useGrid();
  const s = useApp();
  const [choices, setChoices] = useState<any[]>([]);
  const q = useQuery({ queryKey: ['learn', grid?.id, choices.length], queryFn: () => api('/weights/learn', { body: { grid_id: grid!.id, choices } }), enabled: !!grid });
  const pair = q.data?.next as [number, number] | undefined;
  return (
    <div>
      <p>{t('onem.learnQ')}</p>
      {pair && <div className="row">{(['a', 'b'] as const).map((side, q2) => (
        <button key={side} className="btn" onClick={() => setChoices([...choices, { a: pair[0], b: pair[1], chosen: side }])}>
          {side === 'a' ? t('onem.learnA') : t('onem.learnB')}: {grid && CR.map((c, k) => `${t('crit.' + c)} ${Math.round(100 * grid.crit[k * grid.n + pair[q2]])}`).join(' · ')}
        </button>))}</div>}
      <p className="hint">{t('onem.learnNeed', { n: choices.length })}</p>
      {q.data && <Weights w={q.data.weights} />}
      <button className="btn primary" disabled={!q.data?.ready} onClick={() => s.set({ weights: q.data.weights, weightSrc: 'example' })}>{t('onem.learnUse')}</button>
    </div>
  );
}

/** The demo's "Anlaşmazlık haritası": where the experts' own weights give the most different scores. */
function Disagreement(p: { weights: number[] }) {
  const { grid } = useGrid();
  const q = useQuery({ queryKey: ['disagree', grid?.id], queryFn: () => api('/weights/disagreement', { body: { grid_id: grid!.id, weights: p.weights } }), enabled: !!grid });
  const v = useMemo(() => (grid && q.data ? onlyEligible(f32(q.data.disagreement_b64), grid.el) : null), [grid, q.data]);
  const [sel, setSel] = useState<number | null>(null);
  if (!grid) return <p>{t('app.loading')}</p>;
  const mah = (i: number) => (grid.names[grid.mah[i] - 1] ? ` · ${grid.names[grid.mah[i] - 1]}` : '');
  // the same facts as text: the map alone would carry them by colour and by a pin only
  const selText = sel == null || !v || sel < 0 || sel >= grid.n ? ''
    : v[sel] < 0 ? t('onem.disCellNone', { name: cellName(sel, grid.nx) })
      : t('onem.disCell', { name: cellName(sel, grid.nx), v: Math.round(100 * v[sel]) }) + mah(sel);
  return (
    <div>
      <p className="hint">{t('onem.disHint')}</p>
      <ErrorBox error={q.error} />
      {q.data && <p>{t('onem.disMax', { name: cellName(q.data.max_cell, grid.nx) })}{mah(q.data.max_cell)}</p>}
      {selText && <p className="sel" aria-live="polite">{selText}</p>}
      <MapView bbox={grid.bbox} grid={grid} values={v} valueMax={1} height={380} onCell={setSel} selected={sel}
        pins={q.data ? [{ lonlat: cellLonLat(grid, q.data.max_cell), kind: 'sel', label: '!' }] : []} />
      <Legend ramp={t('onem.disLegend')} rampHint={t('legend.lowHigh')} masks />
    </div>
  );
}

export default function Onem() {
  const s = useApp();
  const qc = useQueryClient();
  const [dis, setDis] = useState(false);
  const [tab, setTab] = useState<'ahp' | 'slider' | 'learn'>('ahp');
  const ex = useQuery({ queryKey: ['experts'], queryFn: () => api('/experts') });
  const group = useGroup();
  const [sel, setSel] = useState(0);
  const [label, setLabel] = useState('');
  const [profile, setProfile] = useState('');
  const create = useMutation({ mutationFn: () => api('/experts', { body: { label, profile } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['experts'] }) });
  const [sw, setSw] = useState<number[]>(s.weights);
  const list = ex.data || [];
  const isExpert = s.role === 'uzman';
  useEffect(() => { if (group.data && s.weightSrc === 'ahp') s.set({ weights: group.data.weights }); }, [group.data]);
  return (
    <div className="grid2">
      <Card title={t('onem.title')}>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'ahp'} onClick={() => setTab('ahp')}>{t('onem.ahp')}</button>
          {!isExpert && <button role="tab" aria-selected={tab === 'slider'} onClick={() => setTab('slider')}>{t('onem.slider')}</button>}
          {!isExpert && <button role="tab" aria-selected={tab === 'learn'} onClick={() => setTab('learn')}>{t('onem.learn')}</button>}
        </div>
        <ErrorBox error={ex.error} />
        {tab === 'ahp' && <>
          <div className="row wrap">{list.map((e: any, q: number) => <button key={e.id} className="btn sm" aria-pressed={q === sel} onClick={() => setSel(q)}>{e.label}{e.answered ? ` · CR ${e.cr.toFixed(3)}` : ''}</button>)}
            {list.length > 1 && <button className="btn sm" aria-pressed={sel === list.length} onClick={() => setSel(list.length)}>{t('onem.groupAvg')}</button>}</div>
          {sel === list.length && <GroupPairs experts={list} />}
          {list[sel] && sel < list.length && <AhpForm expert={list[sel]} canEdit={!list[sel].is_synthetic || !isExpert} onSaved={() => { qc.invalidateQueries({ queryKey: ['experts'] }); qc.invalidateQueries({ queryKey: ['group'] }); qc.invalidateQueries({ queryKey: ['disagree'] }); }} />}
          {(isExpert || s.role === 'analist') && <details><summary>{t('onem.newForm')}</summary>
            <label htmlFor="el">{t('onem.label')}</label><input id="el" value={label} onChange={e => setLabel(e.target.value)} />
            <label htmlFor="ep">{t('onem.profile')}</label><input id="ep" value={profile} onChange={e => setProfile(e.target.value)} />
            <button className="btn" disabled={!label} onClick={() => create.mutate()}>{t('onem.newForm')}</button><ErrorBox error={create.error} /></details>}
        </>}
        {tab === 'slider' && <>
          {sw.map((v, k) => <Slider key={k} id={'w' + k} label={cname(k)} value={v} min={0} max={1} step={0.01} onChange={x => setSw(sw.map((y, r) => (r === k ? x : y)))} />)}
          <Weights w={normalize(sw)} />
          <button className="btn primary" onClick={() => s.set({ weights: normalize(sw), weightSrc: 'slider' })}>{t('onem.useSlider')}</button>
          <button className="btn ghost" onClick={() => setSw(W0)}>W0</button>
        </>}
        {tab === 'learn' && <Learn />}
      </Card>
      {!isExpert && <Card title={t('onem.group')}>
        {group.data && <>
          <Weights w={group.data.weights} ranges={group.data.ranges} />
          <p>{t('onem.cr')}: <b>{group.data.cr.toFixed(4).replace('.', ',')}</b> {group.data.cr < 0.1 ? <span className="ok">{t('onem.crOk')}</span> : <span className="bad">{t('onem.crBad')}</span>}</p>
          {group.data.kendall_w != null && <p>{t('onem.kendall')}: <b>{group.data.kendall_w.toFixed(3).replace('.', ',')}</b> ({t('onem.agree.' + group.data.agreement)})</p>}
          {(group.data.experts?.length ?? 0) > 1 && <>
            <button className="btn" aria-expanded={dis} onClick={() => setDis(!dis)}>{t(dis ? 'onem.disClose' : 'onem.disOpen')}</button>
            {dis && <Disagreement weights={group.data.weights} />}
          </>}
          <button className="btn primary" onClick={() => s.set({ weights: group.data.weights, weightSrc: 'ahp' })}>{t('onem.useGroup')}</button>
          <p className="hint">Şu an kullanılan: {s.weightSrc} · {s.weights.map(v => Math.round(v * 100)).join(' / ')}</p>
        </>}
        <ExpertTable experts={list} canSurvey={s.role === 'analist'} />
      </Card>}
    </div>
  );
}
