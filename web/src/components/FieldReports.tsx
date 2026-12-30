import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { t } from '../i18n';
import { ANSWERS, PinKind, Report, Status, at, isUnseen, noteStart, pinIcon, pinKind, siteName, unseenCount, useFieldLayer } from '../lib/field';
import { openSaved } from '../lib/plans';
import { useApp } from '../store/app';

// Field reports for the analyst (#128): the bell with its pop-up, and the layer row, card and legend of the Veri map.

const ICON: Record<PinKind, string> = { new: '!', bad: '✕', seen: '!', ok: '✓' };

/** Reports of every district, read every 30 s (as the decision maker's bell reads the plans). The field worker's list
 *  holds sites of all districts, so the bell must not depend on the district that is open (#131); Veri filters. */
export function useFieldReports() {
  const role = useApp(s => s.role);
  return useQuery({ queryKey: ['fieldReports'], refetchInterval: 30000, enabled: role === 'analist' || role === 'karar',
    queryFn: () => api<{ reports: Report[]; days: number }>('/field/reports?include_ok=1') });
}

function useSetStatus() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (v: { id: number; status: Status }) => api(`/field/reports/${v.id}`, { method: 'PATCH', body: { status: v.status } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['fieldReports'] }) });
}

/** Veri opens at the report's pin with its card; a seen report switches "Görülenleri de göster" on. A report of
 *  another district first opens that district, the way the select on İlçe does. */
export function showOnMap(r: Report) {
  const f = useFieldLayer.getState(), s = useApp.getState();
  if (r.district_idx != null && r.district_idx !== s.district)
    s.set({ district: r.district_idx, windowRank: 0, center: null, planId: null, locks: [], bans: [], area: [] });
  f.set({ on: true, focus: r.id, open: r.id, seen: f.seen || r.status !== 'yeni', ok: f.ok || r.kind === 'ok' });
  location.hash = '#veri';
}

function useOpenPlan() {
  const qc = useQueryClient();
  return (r: Report) => {
    const s = useApp.getState();
    // Güven ve onay opens plans of the analyst's own list; another analyst's plan is named instead
    if (!(qc.getQueryData<any[]>(['plans']) || []).some(p => p.id === r.plan_id)) { s.say(t('fr.notMine', { p: r.plan })); return; }
    s.set({ ...openSaved(r.plan_id), selSeq: r.seq - 1 });
    location.hash = '#guven';
  };
}

const head = (r: Report) => `${r.plan} · ${r.seq}. yer` + (r.neighbourhood ? ' · ' + r.neighbourhood : '');
const headWide = (r: Report) => head(r) + (r.district_name ? ' · ' + r.district_name : '');   // the bell lists every district

/** Analyst: a bell with the reports not seen yet, and a short pop-up when a new one arrives. */
export function FieldBell() {
  const [open, setOpen] = useState(false);
  const [pop, setPop] = useState<Report | null>(null);
  const known = useRef<Set<number> | null>(null);
  const q = useFieldReports();
  const setStatus = useSetStatus();
  const openPlan = useOpenPlan();
  const list = (q.data?.reports || []).filter(r => r.kind !== 'ok').slice(0, 20);
  const n = unseenCount(list);
  useEffect(() => {
    if (!q.data) return;
    const fresh = list.filter(isUnseen);
    const first = known.current ? fresh.find(r => !known.current!.has(r.id)) : undefined;   // nothing pops up for what was there at the start
    known.current = new Set([...(known.current || []), ...fresh.map(r => r.id)]);
    if (first) setPop(first);
  }, [q.data]);
  useEffect(() => { if (!pop) return; const id = setTimeout(() => setPop(null), 20000); return () => clearTimeout(id); }, [pop]);
  const show = (r: Report) => { setOpen(false); setPop(null); showOnMap(r); };
  return <div className="bell">
    <button className="bellbtn" aria-expanded={open} aria-label={t('fr.bell') + (n ? ': ' + t('fr.nNew', { n }) : '')} onClick={() => setOpen(!open)}>
      🔔{n > 0 && <span className="bellnum fr">{n}</span>}</button>
    {open && <div className="bellpop frpop" role="dialog" aria-label={t('fr.bell')}>
      <strong>{t('fr.bell')}{n ? ' · ' + t('fr.nNew', { n }) : ''}</strong>
      <p className="hint">{list.length ? t('fr.bellHint') : t('fr.bellNone')}</p>
      <ul>{list.map(r => { const k = pinKind(r); return <li key={r.id} className={k === 'seen' ? 'seen' : undefined}>
        <span className={'frico ' + k} aria-hidden="true">{pinIcon(r)}</span>
        <div>
          <b>{headWide(r)}</b>
          <p>{r.sentence} {noteStart(r.note)}</p>
          <span className="hint">{[at(r.checked_at), r.by, r.has_photo ? t('fr.photo1') : '', r.status !== 'yeni' ? t('fr.st.' + r.status) + (r.status_by ? ` (${r.status_by})` : '') : '']
            .filter(Boolean).join(' · ')}</span>
          <div className="frbtns">
            <button className="btn primary sm" onClick={() => show(r)}>{t('fr.show')}</button>
            {r.kind === 'unsuitable' && <button className="btn sm" onClick={() => { setOpen(false); openPlan(r); }}>{t('fr.openPlan')}</button>}
            {r.status === 'yeni' && <button className="btn sm" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: r.id, status: 'goruldu' })}>{t('fr.seen')}</button>}
          </div>
        </div></li>; })}</ul>
    </div>}
    {pop && <div className="frtoast" role="status" aria-live="polite">
      <b>🔔 {t('fr.newOne')}</b>
      <p>{siteName(pop)}: {pop.sentence}</p>
      <button className="btn sm" onClick={() => show(pop)}>{t('fr.show')}</button>
      <button className="btn sm ghost" onClick={() => setPop(null)}>{t('fr.close')}</button>
    </div>}
  </div>;
}

/** The row "Saha bildirimleri" in the Veri left panel, under "Sahadan gelen". */
export function FieldLayerRow(p: { reports: Report[]; on: boolean; days?: number; district?: string; elsewhere?: number }) {
  const f = useFieldLayer();
  const n = unseenCount(p.reports), problems = p.reports.filter(r => r.kind !== 'ok').length;
  return <div className="topic frlayer"><h2>{t('fr.fromField')}</h2>
    <div className={'critrow frrow' + (p.on ? ' on' : '')}>
      <label className="check"><input type="checkbox" checked={p.on} onChange={e => f.set({ on: e.target.checked, open: null })} /> <span aria-hidden="true">⚠</span> {t('fr.layer')}</label>
      {n > 0 && <span className="frnew">{t('fr.nNew', { n })}</span>}
    </div>
    <p className="hint">{[t('fr.nReports', { n: problems }), p.district, t('fr.lastDays', { n: p.days ?? 30 })].filter(Boolean).join(' · ')}</p>
    {!!p.elsewhere && <p className="hint frelse">{t('fr.elsewhere', { n: p.elsewhere })}</p>}
    {p.on && <>
      <label className="check"><input type="checkbox" checked={f.seen} onChange={e => f.set({ seen: e.target.checked })} /> {t('fr.optSeen')}</label>
      <label className="check"><input type="checkbox" checked={f.ok} onChange={e => f.set({ ok: e.target.checked })} /> {t('fr.optOk')}</label>
    </>}
  </div>;
}

/** Legend line for the pin colours. */
export function FieldLegend(p: { ok: boolean }) {
  return <p className="frkeys">{(['new', 'bad', 'seen', ...(p.ok ? ['ok'] : [])] as PinKind[]).map(k =>
    <span key={k}><i className={'frico ' + k} aria-hidden="true">{ICON[k]}</i>{t('fr.key.' + k)}</span>)}</p>;
}

function usePhoto(r: Report) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!r.has_photo) return;
    let made = '', gone = false;
    api<Response>(`/field/reports/${r.id}/photo`, { raw: true }).then(x => x.blob())
      .then(b => { if (gone) return; made = URL.createObjectURL(b); setUrl(made); }).catch(() => {});
    return () => { gone = true; setUrl(''); if (made) URL.revokeObjectURL(made); };
  }, [r.id, r.has_photo]);
  return url;
}

/** Card of one report on the Veri map: the four answers, the note, the photo, and Görüldü / Çözüldü / Planı aç. */
export function FieldCard(p: { r: Report; onClose: () => void }) {
  const r = p.r, k = pinKind(r);
  const role = useApp(s => s.role);
  const [big, setBig] = useState(false);
  const photo = usePhoto(r);
  const setStatus = useSetStatus();
  const openPlan = useOpenPlan();
  const state = (v: boolean | null) => (v === true ? 'yes' : v === false ? 'no' : 'unk');
  return <section className="fp frcard" aria-label={t('fr.card')}>
    <div className="fp-head"><b><span className={'frico ' + k} aria-hidden="true">{pinIcon(r)}</span> {t('fr.card')}</b>
      <button className="link" aria-label={t('fr.close')} onClick={p.onClose}>✕</button></div>
    <p className="hint">{[head(r), t('saha.cell', { c: r.cell })].join(' · ')}</p>
    <p className="hint">{[at(r.checked_at), r.by].filter(Boolean).join(' · ')} <span className={'frst ' + r.status}>{t('fr.st.' + r.status)}{r.status !== 'yeni' && r.status_by ? ` (${r.status_by})` : ''}</span></p>
    <ul className="frans">{ANSWERS.map((a, i) => { const s = state(r.answers[a]); return <li key={a} className={s}>
      <i aria-hidden="true">{s === 'yes' ? '✓' : s === 'no' ? '✕' : '?'}</i>{t(`fr.ans.${i}.${s}`)}</li>; })}</ul>
    {r.issue_labels.length > 0 && <p className="frissues">{r.issue_labels.map(x => <span key={x}>⚠ {x}</span>)}</p>}
    {r.note && <blockquote>“{r.note}”</blockquote>}
    {r.has_photo && <button className="frphoto" disabled={!photo} onClick={() => setBig(true)}>
      {photo ? <img src={photo} alt={t('fr.photoAlt')} /> : <span className="ph" />}<span>{t('fr.photoHint')}</span></button>}
    {role === 'analist' && <div className="frbtns">
      <button className={'btn sm' + (r.status === 'yeni' ? ' primary' : '')} disabled={r.status === 'goruldu' || setStatus.isPending} onClick={() => setStatus.mutate({ id: r.id, status: 'goruldu' })}>{t('fr.seen')}</button>
      <button className="btn sm" disabled={r.status === 'cozuldu' || setStatus.isPending} onClick={() => setStatus.mutate({ id: r.id, status: 'cozuldu' })}>{t('fr.solved')}</button>
      <button className="btn sm" onClick={() => openPlan(r)}>{t('fr.openPlanLong')}</button>
    </div>}
    <p className="hint">{t('fr.sameAnswers')}</p>
    {big && photo && <div className="frbig" role="dialog" aria-label={t('fr.photoAlt')} onClick={() => setBig(false)}><img src={photo} alt={t('fr.photoAlt')} /></div>}
  </section>;
}
