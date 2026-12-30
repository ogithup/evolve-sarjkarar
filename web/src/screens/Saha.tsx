import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { ErrorBox } from '../components/ui';
import { t } from '../i18n';
import { ANSWERS, Answers, IssueKind, Task, TaskTab, at, day, dirUrl, inTaskTab, noteStart, previewSentence, reportKind, searchTasks, siteName,
  taskCounts, taskSections } from '../lib/field';
import MapView from '../map/MapView';

// Offline queue in IndexedDB; each check carries a client_uuid so re-sends are idempotent (OFR-09).
const DB = 'sarjkarar-saha';
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'client_uuid' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function qAll(): Promise<any[]> { const d = await idb(); return new Promise(res => { const r = d.transaction('queue').objectStore('queue').getAll(); r.onsuccess = () => res(r.result); }); }
async function qPut(v: any) { const d = await idb(); return new Promise(res => { const tx = d.transaction('queue', 'readwrite'); tx.objectStore('queue').put(v); tx.oncomplete = res; }); }
async function qDel(k: string) { const d = await idb(); return new Promise(res => { const tx = d.transaction('queue', 'readwrite'); tx.objectStore('queue').delete(k); tx.oncomplete = res; }); }

const EMPTY: Answers = { site_ok: null, open_24_7: null, accessible_parking: null, panel_near: null };
const TABS: TaskTab[] = ['bekleyen', 'benim', 'tumu'];
const keyOf = (x: { plan_id: number; seq: number }) => x.plan_id + '/' + x.seq;
const TRI: [boolean | null, string][] = [[true, 'yes'], [false, 'no'], [null, 'unk']];

/** Field worker (#128): a searchable task list, then the check form of one site. A check that names a problem
 *  goes to the analyst's bell and to the Veri map. */
export default function Saha() {
  const tasks = useQuery({ queryKey: ['field'], queryFn: () => api('/field/tasks') });
  const [tab, setTab] = useState<TaskTab>('bekleyen');
  const [q, setQ] = useState('');
  const [cur, setCur] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState<number[]>([]);
  const [ans, setAns] = useState<Answers>(EMPTY);
  const [issues, setIssues] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [net, setNet] = useState(navigator.onLine);
  const [forced, setForced] = useState(false);   // the demo's switch: work offline on purpose
  const online = net && !forced;
  const [queue, setQueue] = useState<any[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const kinds: IssueKind[] = tasks.data?.issue_kinds || [];
  const labels = useMemo(() => Object.fromEntries(kinds.map(k => [k.key, k.label])), [tasks.data]);
  const waiting = new Set(queue.map(keyOf));
  const all: Task[] = (tasks.data?.tasks || []).map((x: Task) => (waiting.has(keyOf(x)) ? { ...x, queued: true } : x));
  const counts = taskCounts(all);
  const sec = taskSections(searchTasks(all.filter(x => inTaskTab(x, tab)), q));
  const task = all.find(x => keyOf(x) === cur);
  const refresh = () => qAll().then(setQueue);
  const flush = async () => {
    for (const it of await qAll()) {
      try { await api('/field/checks', { body: it }); await qDel(it.client_uuid); setLog(l => [...l, `${it.plan}/${it.seq}: ${t('saha.sent')}`]); }
      catch { break; }
    }
    refresh(); tasks.refetch();
  };
  useEffect(() => {
    refresh();
    const on = () => { setNet(true); flush(); }, off = () => setNet(false);
    addEventListener('online', on); addEventListener('offline', off);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);
  const open = (x: Task) => { setCur(keyOf(x)); setAns(EMPTY); setIssues([]); setNote(''); setPhoto(null); scrollTo(0, 0); };
  const send = async () => {
    if (!task) return;
    await qPut({ plan_id: task.plan_id, plan: task.plan, seq: task.seq, client_uuid: crypto.randomUUID(), ...ans, issues,
      note: note.trim() || null, checked_at: new Date().toISOString(), photo_b64: photo });
    setCur(null); await refresh();
    if (online) flush();
  };
  const onPhoto = (f?: File) => { if (!f) return; const r = new FileReader(); r.onload = () => setPhoto(String(r.result)); r.readAsDataURL(f); };
  const netBadge = <span className={'sahnet ' + (online ? 'on' : 'off')}>{online ? t('saha.online') : t('saha.offShort')}</span>;

  const row = (x: Task) => {
    const done = x.checked || !!x.queued;
    const asked = x.requested && !done;
    const facts = [x.neighbourhood, x.charger && x.kw ? `${x.charger} ${x.kw} kW` : '', x.stability != null ? t('saha.rate', { p: Math.round(x.stability * 100) }) : ''];
    return <li key={keyOf(x)}><button className={'sahrow' + (asked ? ' asked' : '') + (done ? ' done' : '')} onClick={() => open(x)}>
      <span className="sahnum" aria-hidden="true">{done ? '✓' : x.seq}</span>
      <span className="sahtxt"><b>{x.plan} · {x.seq}. yer</b>
        <span>{facts.filter(Boolean).join(' · ')}</span>
        {asked && <em>{t('saha.asked')}{x.requested_at ? ' · ' + day(x.requested_at) : ''}</em>}
        {done && <span>{x.queued ? t('saha.inQueue') : t('saha.sentAt', { at: at(x.last?.checked_at) })}
          {x.last && !x.queued ? ' · ' + (x.last.kind === 'ok' ? t('saha.noProblem') : x.last.sentence) : ''}</span>}
      </span><span className="sahgo" aria-hidden="true">›</span></button></li>;
  };

  if (task) {
    const kind = reportKind(ans, issues, note);
    return <div className="phone saha">
      <div className="sahbar"><button className="sahback" onClick={() => setCur(null)}>‹ {t('saha.list')}</button>{netBadge}</div>
      <div className="sahform">
        <h2>{task.plan} · {task.seq}. yer{task.neighbourhood ? ' · ' + task.neighbourhood : ''}</h2>
        <p className="hint">{[t('saha.cell', { c: task.cell }), task.charger && task.kw ? `${task.charger} ${task.kw} kW` : '', task.requested ? t('saha.askedLow') : '']
          .filter(Boolean).join(' · ')}</p>
        <div className="sahmap">
          <MapView bbox={[task.lonlat[0] - 0.004, task.lonlat[1] - 0.0025, task.lonlat[0] + 0.004, task.lonlat[1] + 0.0025]} height={200} controls={false} panel={false}
            pins={[{ lonlat: task.lonlat, kind: 'sug', label: String(task.seq), big: true }]} />
          <a className="btn sm sahdir" href={dirUrl(task.lonlat)} target="_blank" rel="noopener noreferrer">{t('saha.directions')}</a>
        </div>
        <fieldset className="sahset"><legend>{t('saha.seen')}</legend>
          {ANSWERS.map((k, i) => <div key={k} className="sahans" role="radiogroup" aria-label={t('saha.check.' + i)}>
            <span>{t('saha.check.' + i)}</span>
            <span className="tri">{TRI.map(([v, name]) => <button key={name} type="button" role="radio" aria-checked={ans[k] === v} className={name}
              onClick={() => setAns({ ...ans, [k]: v })}>{t('saha.tri.' + name)}</button>)}</span></div>)}
        </fieldset>
        <fieldset className="sahset"><legend>{t('saha.issues')} <small>{t('saha.issuesMany')}</small></legend>
          <div className="sahchips">{kinds.map(k => { const on = issues.includes(k.key); return <button key={k.key} type="button" className="sahchip" aria-pressed={on}
            onClick={() => setIssues(on ? issues.filter(x => x !== k.key) : [...issues, k.key])}>{on ? '⚠ ' : ''}{k.label}</button>; })}</div>
          <textarea rows={2} maxLength={500} value={note} placeholder={t('saha.notePh')} aria-label={t('saha.note')} onChange={e => setNote(e.target.value)} />
        </fieldset>
        <div className="sahphoto">
          {photo && <img src={photo} alt="" />}
          <span>{photo ? t('saha.photoOne') : t('saha.photoNone')}</span>
          <label className="btn sm file">{photo ? t('saha.photoChange') : t('saha.photoAdd')}<input type="file" accept="image/*" capture="environment" hidden onChange={e => onPhoto(e.target.files?.[0])} /></label>
        </div>
        <div className={'sahprev ' + kind} role="status">
          <b>{t(kind === 'ok' ? 'saha.prevOk' : 'saha.prev')}</b>
          {kind === 'ok' ? <span>{t('saha.prevOkText')}</span>
            : <span>{kind === 'unsuitable' ? '✕' : '⚠'} {siteName(task)}: {previewSentence(ans, issues, note, labels)} {noteStart(note, 30)}</span>}
        </div>
      </div>
      <div className="sahsend"><button className="btn primary" onClick={send}>{t('saha.sendReport')}</button></div>
    </div>;
  }

  return (
    <div className="phone saha">
      <div className="sahbar"><b>⚡ {t('saha.title')}</b>{netBadge}</div>
      <div className="sahq"><span>{t('saha.queue', { n: queue.length })}</span>
        <button className="link" aria-pressed={forced} onClick={() => { const f = !forced; setForced(f); if (!f && net) flush(); }}>{forced ? t('saha.forceOnline') : t('saha.forceOffline')}</button></div>
      <div className="sahlist">
        <input type="search" className="sahsearch" value={q} placeholder={t('saha.search')} aria-label={t('saha.search')} onChange={e => setQ(e.target.value)} />
        <div className="sahtabs" role="tablist">{TABS.map(k => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t('saha.tab.' + k)} {counts[k]}</button>)}</div>
        <ErrorBox error={tasks.error} />
        {!tasks.isLoading && !sec.requested.length && !sec.single.length && !sec.folded.length && !sec.done.length && <p className="hint">{t(all.length ? 'saha.noMatch' : 'saha.noTasks')}</p>}
        {sec.requested.length > 0 && <section><h3>{t('saha.secAsked')} · {sec.requested.length}</h3><ul>{sec.requested.map(row)}</ul></section>}
        {(sec.single.length > 0 || sec.folded.length > 0) && <section><h3>{t('saha.secOther')}</h3><ul>
          {sec.single.map(row)}
          {sec.folded.map(g => { const on = unfolded.includes(g.plan_id); return <li key={g.plan_id}>
            <button className="sahrow fold" aria-expanded={on} onClick={() => setUnfolded(on ? unfolded.filter(x => x !== g.plan_id) : [...unfolded, g.plan_id])}>
              <span className="sahtxt"><b>{g.plan}</b> · {t('saha.nSites', { n: g.tasks.length })}</span><span className="sahgo" aria-hidden="true">{on ? '▴' : '▾'}</span></button>
            {on && <ul>{g.tasks.map(row)}</ul>}</li>; })}
        </ul></section>}
        {sec.done.length > 0 && <section><h3>{t(tab === 'tumu' ? 'saha.secDoneAll' : 'saha.secDone')} · {sec.done.length}</h3><ul>{sec.done.map(row)}</ul></section>}
        <ul className="hint sahlog">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
      </div>
    </div>
  );
}
