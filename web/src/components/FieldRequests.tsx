import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { t } from '../i18n';
import { FieldRequest, at, openRequest, requestSteps, shownRequest } from '../lib/field';
import { useApp } from '../store/app';

/** Güven ve onay, under the "Saha" check (#133): the analyst asks for a field check with a note, sees where the request
 *  stands (İstendi -> Saha görevlisi açtı -> Kontrol edildi), changes the note or takes it back, and asks again for a
 *  site that was already checked. The decision maker sees the state only. */
export function FieldAsk(p: { plan: any; rank: number; analyst: boolean }) {
  const qc = useQueryClient();
  const say = useApp(s => s.say);
  const [mode, setMode] = useState<'' | 'ask' | 'edit'>('');
  const [note, setNote] = useState('');
  const list: FieldRequest[] = p.plan.field_requests || [];
  const open = openRequest(list, p.rank), shown = shownRequest(list, p.rank);
  const checked = (p.plan.field || []).some((f: any) => f.seq === p.rank);
  const reload = () => { qc.invalidateQueries({ queryKey: ['plan', p.plan.id] }); qc.invalidateQueries({ queryKey: ['plans'] }); };
  useEffect(() => { setMode(''); }, [p.plan.id, p.rank]);
  // while a request waits, the row follows the field worker (opened, checked) without a reload
  useEffect(() => { if (!open) return; const id = setInterval(reload, 30000); return () => clearInterval(id); }, [open?.id, p.plan.id]);
  const ask = useMutation({ mutationFn: () => api(`/plans/${p.plan.id}/field-request`, { body: { seq: p.rank, note: note.trim() } }),
    onSuccess: () => { reload(); setMode(''); say(t('go.field.done')); } });
  const change = useMutation({ mutationFn: (b: { note?: string; cancel?: boolean }) => api(`/field/requests/${open!.id}`, { method: 'PATCH', body: b }),
    onSuccess: (_r, b) => { reload(); setMode(''); say(t(b.cancel ? 'fq.cancelled' : 'fq.noteSaved')); },
    onError: (e: Error) => { reload(); say(e.message); } });
  if (!shown && !p.analyst) return null;
  return <div className="fqbox">
    {open?.note && <p className="fqnote">{t(p.analyst ? 'fq.yourNote' : 'fq.theNote')} “{open.note}”</p>}
    {shown && <ol className="fqsteps" aria-label={t('fq.steps')}>{requestSteps(shown).map(st =>
      <li key={st.key} className={(st.done ? 'done' : '') + (st.now ? ' now' : '')}>{st.done ? '✓ ' : ''}{t('fq.step.' + st.key)}{st.done && st.at ? ' ' + at(st.at) : ''}</li>)}</ol>}
    {p.analyst && !mode && <div className="frbtns">
      {open ? <>
        <button className="btn sm" onClick={() => { setNote(open.note || ''); setMode('edit'); }}>{t('fq.editNote')}</button>
        <button className="btn sm" disabled={change.isPending} onClick={() => change.mutate({ cancel: true })}>{t('fq.cancel')}</button>
      </> : <button className="btn sm" onClick={() => { setNote(''); setMode('ask'); }}>{t(checked || shown ? 'fq.askAgain' : 'go.field.ask')}</button>}
    </div>}
    {p.analyst && mode && <div className="fqform">
      <b>{t(mode === 'ask' ? 'go.field.ask' : 'fq.editNote')}</b>
      <label className="hint" htmlFor="fqnote">{t('fq.hint')}</label>
      <textarea id="fqnote" rows={2} maxLength={300} value={note} onChange={e => setNote(e.target.value)} />
      <div className="frbtns">
        <button className="btn primary sm" disabled={ask.isPending || change.isPending}
          onClick={() => (mode === 'ask' ? ask.mutate() : change.mutate({ note: note.trim() }))}>{t(mode === 'ask' ? 'fq.send' : 'fq.saveNote')}</button>
        <button className="btn sm" onClick={() => setMode('')}>{t('fq.back')}</button>
      </div>
    </div>}
  </div>;
}
