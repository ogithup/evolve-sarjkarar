import { t } from '../i18n';
import { CRITERIA } from '../lib/criteria';
import { useCriteria } from '../lib/hooks';
import { badge } from '../lib/v2';
import { setupSentences } from '../lib/sentences';
import { laneSentence, opFull, trafficWhy, type Facts } from '../lib/facts';
import type { Limits } from '../lib/warnings';
import { Linked } from './Places';
import { Bar } from './ui';

type Source = { n: number; text: string; url: string };

function Sources(p: { list: Source[]; only?: number[] }) {
  const L = p.only ? p.list.filter(s => p.only!.includes(s.n)) : p.list;
  return <ol className="srcs">{L.map(s => <li key={s.n} value={s.n}>{s.text} · <a href={s.url} target="_blank" rel="noopener noreferrer">{s.url.replace(/^https?:\/\/(www\.)?/, '')}</a></li>)}</ol>;
}

/** "Operatör bakışı (kamuya açık kaynaklardan)": public statements, never an interview (config › operator_view). */
export function OperatorView(p: { ov: { title: string; disclaimer: string; points: { text: string; consequence: string | null; refs: number[] }[]; sources: Source[] } }) {
  const o = p.ov;
  return <section className="opview" aria-label={o.title}>
    <h3>{o.title}</h3>
    <p className="hint">{o.disclaimer}</p>
    <ul>{o.points.map((x, q) => <li key={q}>{x.text}<sup>{x.refs.join(',')}</sup>{x.consequence && <b className="ok"> → {x.consequence}</b>}</li>)}</ul>
    <Sources list={o.sources} />
  </section>;
}

/** Önerilen kurulum with the two tests of rule v2 (#72), told as sentences (draft v3, 24 Dec). */
export function Setup(p: { s: any; facts?: Facts | null }) {
  const [head, ...rest0] = setupSentences(p.s);
  // the road line also says the lanes, the traffic line says what the traffic value is made of
  const rest = [[rest0[0], laneSentence(p.facts)], [rest0[1], trafficWhy(p.facts)]].map(x => x.filter(Boolean).join(' '));
  const oks = [p.s.checks.road_ok, p.s.checks.traffic_ok];
  return <div className="install"><span className="cap">{t('gk.setup')}</span>
    <p className={'big ' + (p.s.type === 'DC' ? 'dc' : 'ac')}><b>{p.s.type} {p.s.kw} kW</b></p>
    <p className="say"><Linked text={head} /></p>
    <ul className="cklist">{rest.map((x, n) => <li key={n} className={oks[n] ? 'ok' : 'bad'}><i aria-hidden="true">{oks[n] ? '✓' : '✕'}</i><span><Linked text={x} /></span></li>)}</ul>
  </div>;
}

export function Parts(p: { parts: Record<string, number>; max?: number }) {
  const { color } = useCriteria();
  return <table className="tbl parts"><tbody>{CRITERIA.map(k => <tr key={k}><td>{t('crit.' + k)}</td>
    <td style={{ width: '55%' }}><Bar value={p.parts[k]} max={p.max ?? 30} color={color[k]} label={t('crit.' + k)} /></td><td className="num">{p.parts[k]}</td></tr>)}</tbody></table>;
}

const ICON: Record<string, string> = { grid: '⚡', wait: '☕', rival: '⛽', spacing: '↔', park: 'P' };

/** "Operatör gözüyle kontrol": one sentence per row; the mark beside it comes only from the answer's `state`. */
export function OperatorChecks(p: { rows: any[]; facts?: Facts | null; lim: Limits }) {
  return <ul className="ops">{p.rows.map(r => {
    const b = badge(r);
    return <li key={r.key} className={b.cls}><i aria-hidden="true">{ICON[r.key]}</i><span><Linked text={opFull(r, p.facts, p.lim)} /></span>
      <span className="sr-only"> ({b.text})</span></li>;
  })}</ul>;
}
