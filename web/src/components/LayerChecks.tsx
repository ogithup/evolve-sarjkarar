import { t } from '../i18n';

/** The overlay layers of /layers/{name} that the full-page screens can show. */
export const LAYERS = ['stations', 'substations', 'poi', 'neighbourhoods', 'bus', 'metro', 'power', 'kgm', 'kgm_lines', 'landuse', 'lanes',
  'osm_only_chargers', 'ocm', 'ses', 'land_prices'];

export function LayerChecks(p: { checked: (layer: string) => boolean; toggle: (layer: string, on: boolean) => void }) {
  return <>{LAYERS.map(l => <label key={l} className="check"><input type="checkbox" checked={p.checked(l)} onChange={e => p.toggle(l, e.target.checked)} /> {t('layers.' + l)}</label>)}</>;
}
