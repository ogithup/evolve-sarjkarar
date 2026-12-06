import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, downloadExport } from '../api/client';
import { Card, ErrorBox } from '../components/ui';
import { pc, t } from '../i18n';
import { useApp } from '../store/app';

export default function Onay() {
  const s = useApp();
  const qc = useQueryClient();
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api('/plans') });
  const [sel, setSel] = useState<number | null>(null);
  const pid = sel ?? s.planId ?? plans.data?.[0]?.id;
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
  return (
    <div className="grid2">
      <Card title={t('onay.log')}>
        <ErrorBox error={plans.error} />
        <table className="tbl"><thead><tr><th>Plan</th><th>Tarih</th><th>k</th><th>{t('plan.coverage')}</th><th>Durum</th></tr></thead>
          <tbody>{(plans.data || []).map((q: any) => <tr key={q.id} className={q.id === pid ? 'on' : ''} onClick={() => setSel(q.id)} tabIndex={0} onKeyDown={e => e.key === 'Enter' && setSel(q.id)}>
            <td>{q.code}</td><td>{q.created_at?.slice(0, 16).replace('T', ' ')}</td><td>{q.k}</td><td>{pc(q.coverage || 0)}</td>
            <td>{q.approved ? (q.stale ? <span className="bad">{t('onay.stale')}</span> : <span className="ok">✓</span>) : '—'}</td></tr>)}</tbody></table>
      </Card>
      {p && <Card title={`${t('onay.title')} · ${p.code}`}>
        {p.stale && <p className="warn" role="alert">{t('onay.stale')} {s.role === 'analist' ? <a href="#plan">{t('onay.toPlan')}</a> : t('onay.analystReruns')}</p>}
        {p.data_changed && !p.stale && <p className="warn">Veri sürümü değişti (snap-{String(p.snapshot_id).padStart(4, '0')} → snap-{String(p.current_snapshot).padStart(4, '0')}).</p>}
        <p>{p.district_name} · {p.picks.length} istasyon · {pc(p.coverage)} · önemler {p.weight_src}</p>
        {p.reason && <p>{t('plan.reason')}: {p.reason}</p>}
        {p.approvals.map((a: any, q: number) => <p key={q} className="ok">{t('onay.approved', { role: t('roles.' + a.role) })}: {a.reason} · {a.approved_at.slice(0, 16).replace('T', ' ')}</p>)}
        {s.role === 'karar' && <><p className="hint">{p.locks?.length || p.bans?.length ? t('onay.needReason') : t('onay.onlyRole')}</p><label htmlFor="ar">{t('onay.reason')}</label><textarea id="ar" value={reason} onChange={e => setReason(e.target.value)} />
          <button className="btn primary" disabled={!!(p.locks?.length || p.bans?.length) && !(reason.trim() || p.reason)} onClick={() => approve.mutate()}>{t('onay.approve')}</button><ErrorBox error={approve.error} /></>}
        <h3>{t('onay.export')}</h3>
        <div className="row wrap">{['geojson', 'csv', 'gpkg', 'pdf'].map(f => <button key={f} className="btn" onClick={() => exportAs(f)}>{f.toUpperCase()}</button>)}</div>
        {exNote && <p className="hint" role="status">{exNote}</p>}
        <ErrorBox error={exErr} />
        <h3>{t('onay.replay')}</h3>
        <button className="btn" onClick={() => replay.mutate()}>{t('onay.replay')}</button>
        {replay.data && <p className={replay.data.identical ? 'ok' : 'bad'}>{replay.data.identical ? t('onay.identical') : t('onay.notIdentical')}</p>}
        <h3>{t('onay.diff')}</h3>
        <select value={other} onChange={e => setOther(e.target.value === '' ? '' : +e.target.value)} aria-label={t('onay.diff')}>
          <option value="">—</option>{(plans.data || []).filter((q: any) => q.id !== pid).map((q: any) => <option key={q.id} value={q.id}>{q.code}</option>)}</select>
        {diff.data && <p>Benzerlik {diff.data.similarity.toFixed(2).replace('.', ',')} · kapsama farkı {(diff.data.coverage_diff * 100).toFixed(1).replace('.', ',')} puan · {JSON.stringify(diff.data.params_diff)}</p>}
        <h3>{t('onay.assumptions')}</h3>
        <table className="tbl small"><thead><tr><th>Ayar</th><th>Değer</th><th>Kaynak</th><th>{t('onay.trValidated')}</th></tr></thead>
          <tbody>{(p.assumptions || []).map((a: any) => <tr key={a.key}><td>{a.key}</td><td>{a.value}</td><td>{a.source}</td><td>{a.tr_validated ? 'evet' : 'hayır'}</td></tr>)}</tbody></table>
      </Card>}
    </div>
  );
}
