import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { ASM_FILTERS, filterAssumptions, type AsmFilter } from '../lib/filters';
import { t } from '../i18n';
import { ErrorBox } from './ui';

export const STATUSES = ['onayli', 'varsayim', 'dogrulanmadi', 'veri_yok'] as const;

/** ONB-01: was each assumption checked in Turkey, with what evidence. */
export function Assumptions(p: { planId: number; canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['assumptions', p.planId], queryFn: () => api('/assumptions?plan_id=' + p.planId) });
  const save = useMutation({ mutationFn: (x: { id: number; status: string; literature?: string }) =>
    api('/assumptions/' + x.id, { method: 'PATCH', body: { status: x.status, ...(x.literature !== undefined ? { literature: x.literature } : {}) } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assumptions', p.planId] }) });
  const items: any[] = q.data?.items || [];
  const [filter, setFilter] = useState<AsmFilter>('all');
  const shown = filterAssumptions(items, filter);
  return <>
    <div className="headrow"><h2>{t('asm.title')}</h2><span className="hint">{t('asm.count', { n: items.length })}</span></div>
    <ErrorBox error={q.error || save.error} />
    <div className="asmbar" role="img" aria-label={STATUSES.map(s => `${t('asm.st.' + s)}: ${items.filter(a => a.status === s).length}`).join(', ')}>
      {STATUSES.map(s => { const n = items.filter(a => a.status === s).length; return <span key={s} className={'asm-' + s} style={{ flex: `${n} 0 auto` }}>{t('asm.st.' + s)} {n}</span>; })}
    </div>
    <div className="chips" role="radiogroup" aria-label={t('asm.filter')}>{ASM_FILTERS.map(f =>
      <button key={f} type="button" role="radio" aria-checked={filter === f} className="chipbtn" onClick={() => setFilter(f)}>{t('asm.f.' + f)}</button>)}</div>
    {!!items.length && !shown.length && <p className="hint" role="status">{t('asm.noMatch')}</p>}
    <div className="tblwrap"><table className="tbl small"><thead><tr><th>{t('asm.name')}</th><th>Değer</th><th>Kaynak</th><th>{t('asm.status')}</th><th>{t('asm.evidence')}</th></tr></thead>
      <tbody>{shown.map(a => <tr key={a.id}><td>{a.key}</td><td>{a.value}</td><td>{a.source}</td>
        <td><select className={'asm-' + a.status} aria-label={t('asm.status') + ' ' + a.key} value={a.status} disabled={!p.canEdit} onChange={e => save.mutate({ id: a.id, status: e.target.value })}>
          {STATUSES.map(s => <option key={s} value={s}>{t('asm.st.' + s)}</option>)}</select></td>
        <td><input aria-label={t('asm.evidence') + ' ' + a.key} defaultValue={a.literature || ''} disabled={!p.canEdit} maxLength={500}
          onBlur={e => e.target.value !== (a.literature || '') && save.mutate({ id: a.id, status: a.status, literature: e.target.value })} /></td></tr>)}</tbody></table></div>
  </>;
}
