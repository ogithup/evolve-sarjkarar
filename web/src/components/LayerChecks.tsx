import { t } from '../i18n';

/** The overlay layers of /layers/{name} that the full-page screens can show. */
export const LAYERS = ['stations', 'substations', 'poi', 'neighbourhoods', 'bus', 'metro', 'power', 'kgm', 'kgm_lines', 'landuse', 'lanes',
  'osm_only_chargers', 'ocm', 'ses', 'land_prices'];

type Pick = { checked: (layer: string) => boolean; toggle: (layer: string, on: boolean) => void; skip?: string[] };
const shown = (skip?: string[]) => LAYERS.filter(l => !(skip || []).includes(l));

export function LayerChecks(p: Pick) {
  return <>{shown(p.skip).map(l => <label key={l} className="check"><input type="checkbox" checked={p.checked(l)} onChange={e => p.toggle(l, e.target.checked)} /> {t('layers.' + l)}</label>)}</>;
}

/** "Haritada göster": the overlay checkboxes as a collapsible section of the right panel (Veri and İlçe), under "İstasyon süzgeci".
 *  The list scrolls inside itself so the panel never reaches the zoom buttons. */
export function LayerBox(p: Pick) {
  const list = shown(p.skip);
  return <details className="fp-layers" open>
    <summary className="fph sep">{t('veri.layers')} <small>{t('veri.nOpen', { n: list.filter(p.checked).length, t: list.length })}</small></summary>
    <div className="layerlist"><LayerChecks {...p} /></div>
    <p className="hint">{t('veri.layersHint')}</p>
  </details>;
}
