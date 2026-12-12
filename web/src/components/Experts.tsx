import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { t } from '../i18n';
import { ErrorBox } from './ui';

/** ONB-21: who gave an opinion; any number of experts; delete removes from the group average. ONB-03: survey count. */
export function ExpertTable(p: { experts: any[]; canSurvey: boolean }) {
  const qc = useQueryClient();
  const del = useMutation({ mutationFn: (id: number) => api('/experts/' + id, { method: 'DELETE' }),
    onSuccess: () => { for (const k of ['experts', 'group', 'disagree']) qc.invalidateQueries({ queryKey: [k] }); } });
  const survey = useQuery({ queryKey: ['survey'], queryFn: () => api('/survey/summary'), enabled: p.canSurvey });
  return <>
    <h3>{t('exp.title')}</h3>
    <table className="tbl small"><thead><tr><th>{t('exp.name')}</th><th>{t('exp.profile')}</th><th>{t('exp.state')}</th><th /></tr></thead>
      <tbody>{p.experts.map(e => <tr key={e.id}><td>{e.label}</td><td>{e.profile || '—'}</td>
        <td><span className={'st ' + (e.answered ? 'good' : 'mid')}>{e.answered ? t('exp.got') : t('exp.wait')}</span></td>
        <td><button className="btn sm" onClick={() => window.confirm(t('exp.confirm', { n: e.label })) && del.mutate(e.id)}>{t('exp.delete')}</button></td></tr>)}</tbody></table>
    <ErrorBox error={del.error} />
    {p.canSurvey && <>
      <h3>{t('survey.title')}</h3>
      <ErrorBox error={survey.error} />
      {survey.data && <p>{t('survey.count', { n: survey.data.responses })}</p>}
      <p className="hint">{t('survey.nochart')}</p>
    </>}
  </>;
}
