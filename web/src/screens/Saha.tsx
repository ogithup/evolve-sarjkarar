import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { ErrorBox } from '../components/ui';
import { t } from '../i18n';
import { ANSWERS, Answer, Answers, IssueKind, Req, Task, TaskTab, answerKey, answerLine, answerPop, at, day, dirUrl, inTaskTab, lastState, noteStart,
  previewSentence, reportKind, sahaBellCount, searchTasks, siteName, taskCounts, taskSections, unopenedCount, unreadCount } from '../lib/field';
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
const reqHead = (r: Req) => [`${r.plan} · ${r.seq}. yer`, r.neighbourhood, r.district_name].filter(Boolean).join(' · ');
/** The site of a request as a task, for the moment before the task list has it. */
const taskOf = (r: Req): Task => ({ plan_id: r.plan_id, plan: r.plan, seq: r.seq, lonlat: r.lonlat, neighbourhood: r.neighbourhood, cell: r.cell,
  district_name: r.district_name, charger: r.charger, kw: r.kw, stability: null, checked: false, mine: false, requested: true, requested_at: r.requested_at,
  last: null, request_id: r.id, request_note: r.note });

/** Field worker (#128): a searchable task list, then the check form of one site. A check that names a problem
 *  goes to the analyst's bell and to the Veri map. */
export default function Saha() {
  const tasks = useQuery({ queryKey: ['field'], queryFn: () => api('/field/tasks') });
  // the analysts' open requests of every district, read every 30 s (#133): bell, pop-up, and the note on the form
  const reqs = useQuery({ queryKey: ['fieldRequests'], queryFn: () => api<{ requests: Req[] }>('/field/requests'), refetchInterval: 30000 });
  const reqList: Req[] = reqs.data?.requests || [];
  // what the analyst did with this field worker's own reports (#136): Görüldü / Çözüldü, read every 30 s as well
  const ans_ = useQuery({ queryKey: ['fieldAnswers'], queryFn: () => api<{ reports: Answer[] }>('/field/my-reports'), refetchInterval: 30000 });
  const ansList: Answer[] = ans_.data?.reports || [];
  const nBell = sahaBellCount(reqList, ansList);
  const [bell, setBell] = useState(false);
  const [pop, setPop] = useState<Req | null>(null);
  const [apop, setApop] = useState<Answer | null>(null);
  const [ansFirst, setAnsFirst] = useState(false);
  const knownAns = useRef<Set<string> | null>(null);
  const [extra, setExtra] = useState<Task | null>(null);
  const known = useRef<Set<number> | null>(null);
  const lastIds = useRef('');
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
  const task = all.find(x => keyOf(x) === cur) ?? (extra && keyOf(extra) === cur ? extra : undefined);
  const refresh = () => qAll().then(setQueue);
  const flush = async () => {
    for (const it of await qAll()) {
      try { await api('/field/checks', { body: it }); await qDel(it.client_uuid); setLog(l => [...l, `${it.plan}/${it.seq}: ${t('saha.sent')}`]); }
      catch { break; }
    }
    refresh(); tasks.refetch(); reqs.refetch();
  };
  useEffect(() => {
    refresh();
    const on = () => { setNet(true); flush(); }, off = () => setNet(false);
    addEventListener('online', on); addEventListener('offline', off);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);
  useEffect(() => {
    if (!reqs.data) return;
    const ids = reqList.map(r => r.id).join(',');
    if (lastIds.current !== ids) { if (known.current) tasks.refetch(); lastIds.current = ids; }   // a new or a withdrawn request changes the list
    const first = known.current ? reqList.find(r => r.status === 'istendi' && !known.current!.has(r.id)) : undefined;   // nothing pops up for what was there at the start
    known.current = new Set([...(known.current || []), ...reqList.map(r => r.id)]);
    if (first) setPop(first);
  }, [reqs.data]);
  useEffect(() => { if (!pop) return; const id = setTimeout(() => setPop(null), 20000); return () => clearTimeout(id); }, [pop]);
  useEffect(() => {
    if (!ans_.data) return;
    const first = knownAns.current ? ansList.find(r => r.unread && !knownAns.current!.has(answerKey(r))) : undefined;   // as for requests: only what arrives later
    knownAns.current = new Set([...(knownAns.current || []), ...ansList.map(answerKey)]);
    if (first) { setApop(first); tasks.refetch(); }
  }, [ans_.data]);
  useEffect(() => { if (!apop) return; const id = setTimeout(() => setApop(null), 20000); return () => clearTimeout(id); }, [apop]);
  /** Opening the bell reads the answers in it; the count drops at once and stays down after a reload. */
  const toggleBell = () => {
    const opening = !bell;
    setBell(opening); setApop(null);
    if (opening) setAnsFirst(unreadCount(ansList) > 0);
    if (opening && unreadCount(ansList) > 0 && online)
      api('/field/my-reports/seen', { method: 'POST' }).then(() => ans_.refetch()).catch(() => {});
  };
  const open = (x: Task) => {
    setCur(keyOf(x)); setAns(EMPTY); setIssues([]); setNote(''); setPhoto(null); setBell(false); setPop(null); scrollTo(0, 0);
    // the analyst's row shows "Saha görevlisi açtı"; offline it is told when the check itself arrives
    if (x.request_id && online) api(`/field/requests/${x.request_id}/opened`, { method: 'POST' }).then(() => reqs.refetch()).catch(() => {});
  };
  const openReq = (r: Req) => { const x = all.find(q => q.plan_id === r.plan_id && q.seq === r.seq); if (!x) setExtra(taskOf(r)); open(x ? { ...x, request_id: r.id, request_note: r.note, requested_at: r.requested_at } : taskOf(r)); };
  const send = async () => {
    if (!task) return;
    await qPut({ plan_id: task.plan_id, plan: task.plan, seq: task.seq, client_uuid: crypto.randomUUID(), ...ans, issues, request_id: task.request_id ?? null,
      note: note.trim() || null, checked_at: new Date().toISOString(), photo_b64: photo });
    setCur(null); await refresh();
    if (online) flush();
  };
  const onPhoto = (f?: File) => { if (!f) return; const r = new FileReader(); r.onload = () => setPhoto(String(r.result)); r.readAsDataURL(f); };
  // "Analistin cevapları" (#136); when the bell opens on unread answers they come first, and stay there while it is open
  const answersPart = <>
    <strong className="sahans-head">{t('saha.ans.head')}{unreadCount(ansList) ? ' · ' + t('fr.nNew', { n: unreadCount(ansList) }) : ''}</strong>
    <p className="hint">{t(ansList.length ? 'saha.ans.hint' : 'saha.ans.none')}</p>
    <ul className="sahansl">{ansList.map(r => <li key={answerKey(r)} className={'ans ' + r.status + (r.unread ? ' unread' : '')}>
      <b>{[`${r.plan} · ${r.seq}. yer`, r.neighbourhood, r.district_name].filter(Boolean).join(' · ')}</b>
      <span className={'sahst ' + r.status}>{r.unread && <i>{t('saha.ans.new')}</i>}{answerLine(r)}</span>
      <p>{r.sentence} {noteStart(r.note)}</p>
      <span className="hint">{[r.status_by, at(r.status_at)].filter(Boolean).join(' · ')}</span></li>)}</ul>
  </>;
  const netBadge = <span className={'sahnet ' + (online ? 'on' : 'off')}>{online ? t('saha.online') : t('saha.offShort')}</span>;

  const row = (x: Task) => {
    const asked = x.requested && !x.queued;      // asked again after a check counts as open work (#133)
    const done = (x.checked || !!x.queued) && !asked;
    const facts = [x.neighbourhood, x.charger && x.kw ? `${x.charger} ${x.kw} kW` : '', x.stability != null ? t('saha.rate', { p: Math.round(x.stability * 100) }) : ''];
    return <li key={keyOf(x)}><button className={'sahrow' + (asked ? ' asked' : '') + (done ? ' done' : '')} onClick={() => open(x)}>
      <span className="sahnum" aria-hidden="true">{done ? '✓' : x.seq}</span>
      <span className="sahtxt"><b>{x.plan} · {x.seq}. yer</b>
        <span>{facts.filter(Boolean).join(' · ')}</span>
        {asked && <em>{t('saha.asked')}{x.requested_at ? ' · ' + day(x.requested_at) : ''}{x.request_note ? ' · ' + noteStart(x.request_note, 40) : ''}</em>}
        {done && <span>{x.queued ? t('saha.inQueue') : t('saha.sentAt', { at: at(x.last?.checked_at) })}
          {x.last && !x.queued ? ' · ' + (x.last.kind === 'ok' ? t('saha.noProblem') : x.last.sentence) : ''}</span>}
        {done && !x.queued && lastState(x.last) && <em className={'sahst ' + (x.last?.status || 'yeni')}>{lastState(x.last)}</em>}
      </span><span className="sahgo" aria-hidden="true">›</span></button></li>;
  };

  if (task) {
    const kind = reportKind(ans, issues, note);
    return <div className="phone saha">
      <div className="sahbar"><button className="sahback" onClick={() => setCur(null)}>‹ {t('saha.list')}</button>{netBadge}</div>
      <div className="sahform">
        <h2>{task.plan} · {task.seq}. yer{task.neighbourhood ? ' · ' + task.neighbourhood : ''}</h2>
        <p className="hint">{[task.district_name, t('saha.cell', { c: task.cell }), task.charger && task.kw ? `${task.charger} ${task.kw} kW` : '']
          .filter(Boolean).join(' · ')}</p>
        {task.requested && <div className="sahask"><b>{t('saha.reqHead', { at: at(task.requested_at) })}</b>
          <span>{task.request_note ? `“${task.request_note}”` : t('saha.reqNoNote')}</span></div>}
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
        {task.requested && <p className="hint sahcloses">{t('saha.reqCloses')}</p>}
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
      <div className="sahbar"><b>⚡ {t('saha.title')}</b><span className="sahright">
        <button className="bellbtn" aria-expanded={bell} aria-label={t('saha.bell') + (nBell ? ': ' + t('fr.nNew', { n: nBell }) : '')}
          onClick={toggleBell}>🔔{nBell > 0 && <span className="bellnum fr">{nBell}</span>}</button>{netBadge}</span></div>
      {bell && <div className="sahreqs" role="dialog" aria-label={t('saha.bell')}>
        {ansFirst && answersPart}
        <strong>{t('saha.reqBell')}{unopenedCount(reqList) ? ' · ' + t('fr.nNew', { n: unopenedCount(reqList) }) : ''}</strong>
        <p className="hint">{t(reqList.length ? 'saha.reqHint' : 'saha.reqNone')}</p>
        <ul>{reqList.map(r => <li key={r.id} className={r.status === 'acildi' ? 'seen' : undefined}>
          <b>{reqHead(r)}</b>
          {r.note && <blockquote>“{r.note}”</blockquote>}
          <span className="hint">{[r.note ? '' : t('saha.reqNoNote'), at(r.requested_at), r.by, r.status === 'acildi' ? t('saha.reqOpened') : ''].filter(Boolean).join(' · ')}</span>
          <button className="btn primary sm" onClick={() => openReq(r)}>{t('saha.reqOpen')}</button></li>)}</ul>
        {!ansFirst && answersPart}
      </div>}
      {pop && <div className="sahpop" role="status" aria-live="polite">
        <b>🔔 {t('saha.reqNew')}</b>
        <p>{[`${pop.plan} / ${pop.seq}. yer`, pop.neighbourhood?.replace(/ Mah\.?$/, ''), pop.district_name].filter(Boolean).join(' · ')}</p>
        <button className="btn sm" onClick={() => openReq(pop)}>{t('saha.reqOpen')}</button>
        <button className="btn sm ghost" onClick={() => setPop(null)}>{t('fr.close')}</button>
      </div>}
      {!pop && apop && <div className="sahpop" role="status" aria-live="polite">
        <b>🔔 {t('saha.ans.pop')}</b>
        <p>{answerPop(apop)}</p>
        <button className="btn sm" onClick={() => { setApop(null); if (!bell) toggleBell(); }}>{t('saha.ans.head')}</button>
        <button className="btn sm ghost" onClick={() => setApop(null)}>{t('fr.close')}</button>
      </div>}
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
