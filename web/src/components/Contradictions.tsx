import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { t } from '../i18n';
import { ErrorBox } from './ui';

/** ONB-10: excluded cell vs an existing station. The list comes from the data side; "stub" = not there yet. */
export function Contradictions(p: { bbox: [number, number, number, number] }) {
  const q = useQuery({ queryKey: ['contra', p.bbox.join(',')], queryFn: () => api('/layers/contradictions?bbox=' + p.bbox.join(',')) });
  const feats: any[] = q.data?.features || [];
  return <div className="res contra">
    <b>{t('veri.contra')}</b> <span className="hint">{t('veri.contraHint')}</span>
    <ErrorBox error={q.error} />
    {q.data && q.data.status === 'stub' && <p className="nodata"><span className="tag">{t('veri.searching')}</span></p>}
    {q.data && q.data.status !== 'stub' && !feats.length && <p>{t('veri.contraNone')}</p>}
    {feats.length > 0 && <ul>{feats.map((f, i) => <li key={i}>{f.properties?.name || f.properties?.cell} · {f.properties?.reason}</li>)}</ul>}
  </div>;
}
