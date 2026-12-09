import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox, Progress } from '../components/ui';
import { t } from '../i18n';
import { useJob } from '../lib/hooks';

export default function Admin() {
  const [src, setSrc] = useState('epdk');
  const [dry, setDry] = useState(true);
  const [job, setJob] = useState<string | null>(null);
  const run = useMutation({ mutationFn: () => api(`/admin/refresh/${src}?dry_run=${dry}`, { method: 'POST' }), onSuccess: r => setJob(r.job_id) });
  const jq = useJob(job);
  const [name, setName] = useState('');
  const add = useMutation({ mutationFn: () => api('/admin/districts', { body: { name } }) });
  return (
    <Card title={t('admin.title')}>
      <label htmlFor="as">{t('admin.refresh')}</label>
      <select id="as" value={src} onChange={e => setSrc(e.target.value)}>{['epdk', 'osm', 'worldpop', 'ocm', 'seffaf', 'slope'].map(s => <option key={s}>{s}</option>)}</select>
      <label className="check"><input type="checkbox" checked={dry} onChange={e => setDry(e.target.checked)} /> {t('admin.dry')}</label>
      <button className="btn primary" onClick={() => run.mutate()}>{t('admin.refresh')}</button>
      <ErrorBox error={run.error} />
      {jq.data && <>{jq.data.status !== 'done' && <Progress value={jq.data.progress} />}<pre className="small">{jq.data.result?.stdout || jq.data.error}</pre></>}
      <label htmlFor="nd">{t('admin.newDistrict')}</label>
      <input id="nd" value={name} onChange={e => setName(e.target.value)} />
      <button className="btn" disabled={!name} onClick={() => add.mutate()}>{t('admin.newDistrict')}</button>
      {add.data && <pre className="small">{JSON.stringify(add.data, null, 1)}</pre>}
      <ErrorBox error={add.error} />
    </Card>
  );
}
