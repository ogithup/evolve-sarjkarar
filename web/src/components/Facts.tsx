import { t } from '../i18n';
import { GROUPS } from '../lib/groups';
import type { EnvLine } from '../lib/facts';
import type { Place } from '../lib/places';

const COLOR = Object.fromEntries(GROUPS.map(g => [g.key, g.color]));

/** The three lines under the summary of "Neden burası?": plain sentences, no labels; the bar on the left has the colour of the
 *  group (Müşteri, Kurulum, Kazanç) from "Neye önem veriyorsun?". A fact is an underlined button that shows it on the map;
 *  ▲ ends a line whose facts cause a warning (the warning itself is in the list below). */
export function EnvLines(p: { lines: EnvLine[]; show: (q: Place, key: string) => void }) {
  return <div className="envlines">{p.lines.map((l, n) => <p key={n} className="envl" style={{ borderLeftColor: COLOR[l.group] }}>
    {l.segs.map((s, q) => s.place
      ? <button key={q} type="button" className="placelink" title={s.title} onClick={e => { e.stopPropagation(); p.show(s.place!, 'fact'); }}>{s.text}</button>
      : <span key={q}>{s.text}</span>)}
    {l.warn && <> <span className="envwarn" role="img" aria-label={t('fx.warnAria')}>▲</span></>}</p>)}</div>;
}
