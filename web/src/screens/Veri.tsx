import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { Card, ErrorBox, Legend } from '../components/ui';
import { nf, t } from '../i18n';
import { useGrid } from '../lib/hooks';
import MapView from '../map/MapView';

const LAYERS = ['stations', 'substations', 'poi', 'masks', 'neighbourhoods', 'bus', 'metro', 'power', 'kgm', 'ocm'];

export default function Veri() {
  const fr = useQuery({ queryKey: ['fresh'], queryFn: () => api('/layers/freshness') });
  const { grid } = useGrid();
  const [on, setOn] = useState<string[]>(['stations', 'substations']);
  return (
    <div className="grid2">
      <Card title={t('veri.title')}>
        <ErrorBox error={fr.error} />
        <table className="tbl"><thead><tr><th>{t('veri.layer')}</th><th>{t('veri.source')}</th><th>{t('veri.date')}</th><th>{t('veri.count')}</th><th>{t('veri.status')}</th><th>{t('veri.licence')}</th></tr></thead>
          <tbody>{(fr.data?.rows || []).map((r: any) => (
            <tr key={r.layer}><td>{r.layer}{!r.scored && <span className="tag">{t('veri.notScored')}</span>}</td><td>{r.source}</td><td>{r.date}</td>
              <td>{r.count ? nf(r.count) : '—'}</td><td><span className={'st ' + r.status}>{t('veri.status.' + r.status)}</span></td><td className="hint">{r.licence}</td></tr>))}
          </tbody></table>
        <p className="hint">{fr.data?.note_trafo}</p>
        <fieldset><legend>{t('veri.layers')}</legend>
          {LAYERS.map(l => <label key={l} className="check"><input type="checkbox" checked={on.includes(l)} onChange={e => setOn(e.target.checked ? [...on, l] : on.filter(x => x !== l))} /> {t('layers.' + l)}</label>)}
        </fieldset>
      </Card>
      <div>
        {grid && <MapView bbox={grid.bbox} layers={on} height={600} />}
        <Legend stations layers={on} />
      </div>
    </div>
  );
}
