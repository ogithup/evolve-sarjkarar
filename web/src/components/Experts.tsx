import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { t } from '../i18n';
import { CRIT_COLOR, CRITERIA } from '../lib/criteria';
import { surveyShares } from '../lib/survey';
import { ErrorBox } from './ui';

/** ONB-21: who gave an opinion; any number of experts; delete removes from the group average. ONB-03: survey count. */
export function ExpertTable(p: { experts: any[]; canSurvey: boolean; weights?: number[] }) {
  const qc = useQueryClient();
  const del = useMutation({ mutationFn: (id: number) => api('/experts/' + id, { method: 'DELETE' }),
    onSuccess: () => { for (const k of ['experts', 'group', 'disagree']) qc.invalidateQueries({ queryKey: [k] }); } });
  const survey = useQuery({ queryKey: ['survey'], queryFn: () => api('/survey'), enabled: p.canSurvey });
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
      {(() => {
        const sh = surveyShares(survey.data?.criteria);
        if (!sh || !p.weights) return <p className="hint">{t('survey.nochart')}</p>;
        return <>
          <div className="svchart" role="img" aria-label={t('survey.chartLabel')}>
            {CRITERIA.map((k, i) => <div key={k} className="svrow"><span>{t('crit.' + k)}</span>
              <div><div className="svbar" style={{ width: (p.weights![i] * 100) + '%', background: CRIT_COLOR[k] }} title={t('survey.expert') + ' %' + Math.round(p.weights![i] * 100)} />
                <div className="svbar hatch" style={{ width: (sh[i] * 100) + '%', color: CRIT_COLOR[k] }} title={t('survey.users') + ' %' + Math.round(sh[i] * 100)} /></div>
              <b>%{Math.round(p.weights![i] * 100)} · %{Math.round(sh[i] * 100)}</b></div>)}
          </div>
          <p className="hint">{t('survey.legend')}</p>
        </>;
      })()}
    </>}
  </>;
}
