import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { Bar, Card, ErrorBox, Legend, Progress } from '../components/ui';
import { t } from '../i18n';
import { contextHtml } from '../lib/cellcard';
import { useCancel, useGrid, useJob, useScores } from '../lib/hooks';
import MapView from '../map/MapView';
import { Money, Recommend } from '../components/Recommend';
import { CRIT_COLOR } from '../lib/criteria';
import { useApp } from '../store/app';

const CR = ['trafik', 'nufus', 'market', 'anayol', 'elektrik', 'rakip', 'arsa'];

function Parts(p: { parts: number[]; total: number }) {
  return <table className="tbl"><tbody>{p.parts.map((v, k) => <tr key={k}><td>{t('crit.' + CR[k])}</td><td style={{ width: '50%' }}><Bar value={v} max={40} color={CRIT_COLOR[CR[k]]} /></td><td>{v}</td></tr>)}
    <tr><td><b>{t('why.total', { t: p.total })}</b></td><td></td><td><b>{p.total}</b></td></tr></tbody></table>;
}

export default function Gerekce() {
  const s = useApp();
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api('/plans') });
  const pid = s.planId ?? plans.data?.[0]?.id;
  const plan = useQuery({ queryKey: ['plan', pid], queryFn: () => api('/plans/' + pid), enabled: !!pid });
  const { grid } = useGrid();
  const { sc } = useScores(grid);
  const [cell, setCell] = useState<number | null>(s.whyCell);   // set by the cards of the suitability and plan maps
  const picks = plan.data?.picks || [];
  const c = cell ?? picks[s.selSeq]?.cell;
  const ex = useQuery({ queryKey: ['explain', pid, c], queryFn: () => api(`/plans/${pid}/explain/${c}`), enabled: !!pid && c != null });
  const [job, setJob] = useState<string | null>(null);
  const wi = useMutation({ mutationFn: () => api(`/plans/${pid}/whatif/${c}`, { method: 'POST' }), onSuccess: r => setJob(r.job_id) });
  const jq = useJob(job);
  const cancel = useCancel();
  if (!pid) return <Card title={t('why.title')}><p>{t('test.needPlan')}</p></Card>;
  const e = ex.data;
  const why = (w: any) => w.code === 'masked' ? t('why.code.masked', { why: t('mask.' + w.kind) }) : w.code === 'dmin' ? t('why.code.dmin', { m: w.m })
    : w.code === 'score' ? t('why.code.score', { s: Math.round(w.score), low: Math.round(w.lowest) }) : t('why.code.' + w.code);
  const res = jq.data?.result?.result;
  return (
    <div className="grid2">
      <Card title={`${t('why.title')} · ${plan.data?.code || ''}`}>
        <div className="row wrap" role="group" aria-label={t('why.pick')}>{picks.map((p: any, q: number) => <button key={p.seq} className="btn sm" aria-pressed={cell == null && q === s.selSeq} onClick={() => { setCell(null); s.set({ selSeq: q, whyCell: null }); setJob(null); }}>{p.seq}</button>)}</div>
        <ErrorBox error={ex.error} />
        {e && <>
          <h3>{e.name} · {e.neighbourhood}</h3>
          <p>{t('why.parts')}</p>
          <Parts parts={e.parts} total={e.total} />
          <p>{t('why.conf', { c: t('why.conf.' + e.confidence_label) })} · {e.slope_ok ? t('why.slopeOk') : <span className="bad">{t('why.slopeBad')}</span>}</p>
          <p>{t('why.facility', { h: e.facility.hours, w: e.facility.wheelchair })}</p>
          <p>{t('why.charger', { cur: e.charger.current, kw: e.charger.kw })} ({t('why.charger.' + e.charger.why)})</p>
          <Recommend e={e} picks={picks} dmin={plan.data.d_min} />
          <Money key={e.cell} kw={e.charger.kw} />
          <p><a className="btn" href="#onay">{t('why.save')}</a></p>
          <p className="hint" dangerouslySetInnerHTML={{ __html: contextHtml(e.context, e.lonlat) }} />
          {!e.picked && <><h3>{t('why.notPicked')}</h3><p>{why(e.why_not)}</p>
            {e.min_l1?.feasible && <p className="hint">{t('why.l1', { l1: Math.round(e.min_l1.l1 * 100) })}</p>}
            <button className="btn" onClick={() => wi.mutate()}>{t('why.whatif')} {t('why.whatifRun')}</button>
            {jq.data && jq.data.status !== 'done' && <Progress value={jq.data.progress} onCancel={() => job && cancel.mutate(job)} />}
            {res && <p>{res.k < 0 ? t('why.whatifNone') : t('why.whatifRes', { c: t('crit.' + CR[res.k]), from: Math.round(res.from * 100), to: Math.round(res.to * 100) })}</p>}
          </>}
          {e.compare && <><h3>{t('why.ab')}</h3><div className="grid2 tight">
            <div><b>{t('why.a')}</b><Parts parts={e.compare.a.parts} total={e.compare.a.total} /></div>
            <div><b>{t('why.b')}</b><Parts parts={e.compare.b.parts} total={e.compare.b.total} /></div></div></>}
        </>}
        <p className="hint">{t('why.clickCell')}</p>
      </Card>
      <div>
        {grid && <MapView bbox={grid.bbox} grid={grid} values={sc} selected={c} onCell={i => { setCell(i); setJob(null); }}
          pins={picks.map((p: any) => ({ lonlat: p.lonlat, kind: 'pick', label: String(p.seq) }))} height={620} />}
        <Legend score masks />
      </div>
    </div>
  );
}
