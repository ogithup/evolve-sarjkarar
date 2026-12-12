import { useMutation } from '@tanstack/react-query';
import { api } from '../api/client';
import { t } from '../i18n';
import { effective, type GridData } from '../lib/hooks';
import { useApp } from '../store/app';
import { ErrorBox } from './ui';

export const ALPHAS = [0, 0.25, 0.5, 0.75, 1];

/** How coverage and mean score trade off along alpha: one preview per value (the greedy plan, same as the screen). */
export function Pareto(p: { grid: GridData }) {
  const s = useApp();
  const run = useMutation({ mutationFn: () => Promise.all(ALPHAS.map(a => api('/plans/preview', { body: { grid_id: p.grid.id,
    weights: effective(s.weights, p.grid.available), k: s.k, d_min: s.dmin, alpha: a, locks: s.locks, bans: s.bans, phased: s.phased, power_idx: s.power } })
    .then(r => ({ a, cov: r.coverage * 100, score: r.mean_score as number })))) });
  const d = run.data;
  return <details className="pareto">
    <summary>{t('pareto.title')}</summary>
    <button className="btn sm" disabled={run.isPending} onClick={() => run.mutate()}>{t('pareto.run')}</button>
    <ErrorBox error={run.error} />
    {d && <>
      <svg className="curve" viewBox="0 0 320 180" role="img" aria-label={t('pareto.title')}>
        {d.map(q => { const x = 30 + q.cov * 2.7, y = 160 - q.score * 1.5; return <g key={q.a}>
          <circle cx={x} cy={y} r={5} fill="#27907B" /><text x={x + 7} y={y - 4} fontSize={10}>α {String(q.a).replace('.', ',')}</text></g>; })}
        <line x1={30} y1={160} x2={310} y2={160} stroke="#d9dee7" /><line x1={30} y1={10} x2={30} y2={160} stroke="#d9dee7" />
        <text x={160} y={176} fontSize={10}>{t('pareto.cov')} %</text><text x={2} y={12} fontSize={10}>{t('pareto.score')}</text>
      </svg>
      <table className="tbl small"><thead><tr><th>{t('pareto.alpha')}</th><th>{t('pareto.cov')}</th><th>{t('pareto.score')}</th></tr></thead>
        <tbody>{d.map(q => <tr key={q.a}><td>{String(q.a).replace('.', ',')}</td><td>%{q.cov.toFixed(1).replace('.', ',')}</td><td>{q.score.toFixed(1).replace('.', ',')}</td></tr>)}</tbody></table>
    </>}
  </details>;
}
