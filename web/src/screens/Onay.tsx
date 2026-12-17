import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, downloadExport } from '../api/client';
import { ErrorBox } from '../components/ui';
import { pc, t } from '../i18n';
import { filterPlans } from '../lib/filters';
import { useApp } from '../store/app';
import { Assumptions } from '../components/Assumptions';

export default function Onay() {
  const s = useApp();
  const qc = useQueryClient();
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api('/plans') });
  const pid = s.planId ?? plans.data?.[0]?.id;
  const setSel = (id: number) => s.set({ planId: id, selSeq: 0 });
  const plan = useQuery({ queryKey: ['plan', pid], queryFn: () => api('/plans/' + pid), enabled: !!pid });
  const [reason, setReason] = useState('');
  const approve = useMutation({ mutationFn: () => api(`/plans/${pid}/approve`, { body: { reason } }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['plan', pid] }); qc.invalidateQueries({ queryKey: ['plans'] }); } });
  const replay = useMutation({ mutationFn: () => api(`/plans/${pid}/replay`, { method: 'POST' }) });
  const [other, setOther] = useState<number | ''>('');
  const diff = useQuery({ queryKey: ['diff', pid, other], queryFn: () => api(`/plans/diff?a=${pid}&b=${other}`), enabled: !!pid && other !== '' });
  const p = plan.data;
  const [exNote, setExNote] = useState('');
  const [exErr, setExErr] = useState<unknown>(null);
  const exportAs = async (f: string) => {
    setExNote(''); setExErr(null);
    try {
      const how = await downloadExport(`/plans/${pid}/export?format=${f}`, p.code, f);
      if (how !== 'file') setExNote(t('onay.pdf.' + how));
    } catch (x) { setExErr(x); }
  };
  const list: any[] = plans.data || [];
  const [find, setFind] = useState('');
  const found = filterPlans(list, find);
  const day = (d?: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)} ${d.slice(11, 16)}` : '');
  const canApprove = s.role === 'karar';
  const needsReason = !!(p?.locks?.length || p?.bans?.length) && !(reason.trim() || p?.reason);
  return (
    <div className="onay3">
      <section className="card">
        <div className="headrow"><h2>{t('onay.log')}</h2><span className="hint">{t('onay.count', { n: list.length })}</span></div>
        <ErrorBox error={plans.error} />
        <input type="search" className="plansearch" aria-label={t('onay.search')} placeholder={t('onay.search')} value={find} onChange={e => setFind(e.target.value)} />
        {!!list.length && !found.length && <p className="hint" role="status">{t('onay.noMatch')}</p>}
        <div className="scroll"><table className="tbl"><thead><tr><th>Plan</th><th>{t('onay.date')}</th><th>{t('onay.coverage')}</th><th>{t('onay.col')}</th></tr></thead>
          <tbody>{found.map(q => <tr key={q.id} className={q.id === pid ? 'on' : ''} onClick={() => setSel(q.id)} tabIndex={0} onKeyDown={e => e.key === 'Enter' && setSel(q.id)}>
            <td>{q.code}</td><td>{day(q.created_at)}</td><td>{pc(q.coverage || 0)}</td>
            <td>{q.approved ? (q.stale ? <span className="bad">{t('onay.stale')}</span> : <span className="ok">✓</span>) : '—'}</td></tr>)}</tbody></table></div>
      </section>
      <section className="card">
        <ErrorBox error={plan.error} />
        {p && <>
          <div className="headrow"><h2>{p.code} · {t(p.approvals.length ? 'onay.isApproved' : 'onay.notApproved')}</h2><span className="hint">{p.district_name}</span></div>
          <div className="fp-stats">
            <div className="fp-stat"><b>{p.picks.length}</b><span>{t('onay.stations')}</span></div>
            <div className="fp-stat"><b>{pc(p.coverage || 0)}</b><span>{t('onay.coverageTile')}</span></div>
            <div className="fp-stat"><b>{p.weight_src === 'ahp' ? 'AHP' : p.yer_sec || p.weight_src === 'levels' ? 'Az/Orta/Çok' : p.weight_src}</b><span>{t('onay.weights')}</span></div>
          </div>
          {p.stale && <p className="warn" role="alert">{t('onay.stale')} {s.role === 'analist' ? <a href="#yersec">{t('onay.toPlan')}</a> : t('onay.analystReruns')}</p>}
          {p.data_changed && !p.stale && <p className="warn">Veri sürümü değişti (snap-{String(p.snapshot_id).padStart(4, '0')} → snap-{String(p.current_snapshot).padStart(4, '0')}).</p>}
          {p.reason && <p>{t('plan.reason')}: {p.reason}</p>}
          {p.approvals.map((a: any, q: number) => <p key={q} className="ok">{t('onay.approved', { role: t('roles.' + a.role) })}: {a.reason} · {a.approved_at.slice(0, 16).replace('T', ' ')}</p>)}
          <p className="warn">{p.locks?.length || p.bans?.length ? t('onay.needReason') + ' ' : ''}{t('onay.whoApproves')}{canApprove ? ' ' + t('onay.onlyRole') : ''}</p>
          <label className="cap" htmlFor="ar">{t('onay.reason')}</label>
          <textarea id="ar" value={reason} disabled={!canApprove} placeholder={t('onay.reasonHint')} onChange={e => setReason(e.target.value)} />
          <button className="btn primary full" disabled={!canApprove || needsReason || approve.isPending} onClick={() => approve.mutate()}>{t('onay.approve')}</button>
          <ErrorBox error={approve.error} />
          <h3 className="cap">{t('onay.export')}</h3>
          <div className="row wrap">{([['pdf', t('onay.pdfBtn')], ['geojson', 'GeoJSON'], ['csv', 'CSV'], ['gpkg', 'GPKG']] as const).map(([f, label]) =>
            <button key={f} className={'btn' + (f === 'pdf' ? ' blue' : '')} onClick={() => exportAs(f)}>{label}</button>)}</div>
          {exNote && <p className="hint" role="status">{exNote}</p>}
          <ErrorBox error={exErr} />
          <h3 className="cap">{t('onay.replay')}</h3>
          <button className="btn full" onClick={() => replay.mutate()}>{t('onay.replay')}</button>
          <ErrorBox error={replay.error} />
          {replay.data && <p className={replay.data.identical ? 'ok' : 'bad'}>{replay.data.identical ? t('onay.identical') : t('onay.notIdentical')}</p>}
          <h3 className="cap">{t('onay.diff')}</h3>
          <select value={other} onChange={e => setOther(e.target.value === '' ? '' : +e.target.value)} aria-label={t('onay.diff')}>
            <option value="">—</option>{list.filter(q => q.id !== pid).map(q => <option key={q.id} value={q.id}>{q.code}</option>)}</select>
          <ErrorBox error={diff.error} />
          {diff.data && <p>Benzerlik {diff.data.similarity.toFixed(2).replace('.', ',')} · kapsama farkı {(diff.data.coverage_diff * 100).toFixed(1).replace('.', ',')} puan · {JSON.stringify(diff.data.params_diff)}</p>}
        </>}
      </section>
      <section className="card">
        {p && <Assumptions key={p.id} planId={p.id} canEdit={s.role === 'analist' || s.role === 'karar'} />}
      </section>
    </div>
  );
}
