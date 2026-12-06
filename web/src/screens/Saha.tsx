import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox } from '../components/ui';
import { t } from '../i18n';
import MapView from '../map/MapView';

// Offline queue in IndexedDB; each check carries a client_uuid so re-sends are idempotent (OFR-09).
const DB = 'sarjkarar-saha';
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'client_uuid' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function qAll(): Promise<any[]> { const d = await idb(); return new Promise(res => { const r = d.transaction('queue').objectStore('queue').getAll(); r.onsuccess = () => res(r.result); }); }
async function qPut(v: any) { const d = await idb(); return new Promise(res => { const tx = d.transaction('queue', 'readwrite'); tx.objectStore('queue').put(v); tx.oncomplete = res; }); }
async function qDel(k: string) { const d = await idb(); return new Promise(res => { const tx = d.transaction('queue', 'readwrite'); tx.objectStore('queue').delete(k); tx.oncomplete = res; }); }

export default function Saha() {
  const tasks = useQuery({ queryKey: ['field'], queryFn: () => api('/field/tasks') });
  const [idx, setIdx] = useState(0);
  const [chk, setChk] = useState([true, true, false, false]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [net, setNet] = useState(navigator.onLine);
  const [forced, setForced] = useState(false);   // the demo's switch: work offline on purpose
  const online = net && !forced;
  const setOnline = setNet;
  const [queue, setQueue] = useState<any[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const list = tasks.data?.tasks || [];
  const cur = list[idx];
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
    const on = () => { setOnline(true); flush(); }, off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);
  const send = async () => {
    if (!cur) return;
    await qPut({ plan_id: cur.plan_id, plan: cur.plan, seq: cur.seq, client_uuid: crypto.randomUUID(), site_ok: chk[0], open_24_7: chk[1],
      accessible_parking: chk[2], panel_near: chk[3], checked_at: new Date().toISOString(), photo_b64: photo });
    setPhoto(null); await refresh();
    if (online) flush();
  };
  const onPhoto = (f?: File) => { if (!f) return; const r = new FileReader(); r.onload = () => setPhoto(String(r.result)); r.readAsDataURL(f); };
  return (
    <div className="phone">
      <Card title={t('saha.title')}>
        <button className="btn sm" aria-pressed={forced} onClick={() => { const f = !forced; setForced(f); if (!f && net) flush(); }}>{forced ? t('saha.forceOnline') : t('saha.forceOffline')}</button>
        <p className={online ? 'ok' : 'warn'}>{online ? t('saha.online') : t('saha.offline')} · {t('saha.queue', { n: queue.length })}</p>
        <ErrorBox error={tasks.error} />
        {!list.length && <p>{t('saha.noTasks')}</p>}
        <div className="row wrap">{list.map((q: any, i: number) => <button key={q.plan + q.seq} className="btn sm" aria-pressed={i === idx} onClick={() => setIdx(i)}>{q.plan}/{q.seq}{q.checked ? ' ✓' : ''}</button>)}</div>
        {cur && <>
          <p><b>{cur.plan} · {cur.seq}. yer</b> {cur.neighbourhood} {cur.stability != null && `· seçilme %${Math.round(cur.stability * 100)}`}</p>
          <MapView bbox={[cur.lonlat[0] - 0.006, cur.lonlat[1] - 0.004, cur.lonlat[0] + 0.006, cur.lonlat[1] + 0.004]} pins={[{ lonlat: cur.lonlat, kind: 'pick', label: String(cur.seq) }]} height={260} />
          {[0, 1, 2, 3].map(k => <label key={k} className="check"><input type="checkbox" checked={chk[k]} onChange={e => setChk(chk.map((v, r) => (r === k ? e.target.checked : v)))} /> {t('saha.check.' + k)}</label>)}
          <label className="btn file">{t('saha.photo')}<input type="file" accept="image/*" capture="environment" hidden onChange={e => onPhoto(e.target.files?.[0])} /></label>
          {photo && <img src={photo} alt="" className="thumb" />}
          <button className="btn primary" onClick={send}>{t('saha.send')}</button>
        </>}
        <ul className="hint">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
      </Card>
    </div>
  );
}
