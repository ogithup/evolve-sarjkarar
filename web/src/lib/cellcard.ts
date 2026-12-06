import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { nf } from '../i18n';

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const KGM_T = ['', '0–2.999', '3.000–5.999', '6.000–9.999', '10.000–19.999', '20.000–49.999', '50.000 ve üstü'];

/** Facts about one cell from the server (opening hours, wheelchair access, the EPDK site on it, neighbourhood, KGM). */
export function useCellInfo(gridId: string | undefined, i: number | null | undefined) {
  return useQuery({ queryKey: ['cellinfo', gridId, i], enabled: !!gridId && i != null && i >= 0, staleTime: Infinity,
    queryFn: () => api(`/grid/${gridId}/cell/${i}`) });
}

/** The demo's "whereT": registered vs WorldPop population, the KGM road class and count, a link to the parcel search. */
export function contextHtml(c: any, lonlat: [number, number]): string {
  const L: string[] = [];
  if (c?.mahalle?.off) L.push(`${esc(c.mahalle.name)}: kayıtlı nüfus ${nf(c.mahalle.off)} (Şeffaf Ankara); aynı sınırda WorldPop 2023 ≈ ${nf(c.mahalle.pop)}.`);
  if (c?.kgm_line) L.push(`${c.kgm_line.m} m ötedeki ${c.kgm_line.motorway ? 'otoyol' : 'devlet yolu'} kesimi KGM’ye göre günde ${KGM_T[c.kgm_line.cls]} taşıt sınıfında (2025); puana girmez.`);
  if (c?.kgm) L.push(`En yakın KGM sayım noktası ${String(c.kgm.km).replace('.', ',')} km uzakta: ${nf(c.kgm.aadt)} taşıt/gün (2025${c.kgm.road ? ', ' + esc(c.kgm.road) : c.kgm.motorway ? ', otoyol' : ''}); puana girmez.`);
  L.push(`Koordinat: ${lonlat[1].toFixed(5)}, ${lonlat[0].toFixed(5)}. Parsel bilgisi için <a href="https://parselsorgu.tkgm.gov.tr/#ara/cografi/${lonlat[1].toFixed(6)}/${lonlat[0].toFixed(6)}" target="_blank" rel="noopener">TKGM Parsel Sorgu</a>’da bu koordinatı arayın.`);
  return L.join(' ');
}

/** The lines every cell card shares: the EPDK site on the cell, opening hours, wheelchair access, data confidence. */
export function infoHtml(d: any): string {
  if (!d) return '<span class="hint">Tesis bilgisi yükleniyor…</span>';
  const s = d.site;
  return (s ? `<span>EPDK: <b>${esc(s.name)}</b>${s.brand ? ' (' + esc(s.brand) + ')' : ''}<br>${s.public ? 'halka açık' : 'özel'}, ${s.n_dc} DC + ${s.n_ac} AC soket${s.n_dc ? ', en yüksek ' + s.kw + ' kW' : ''}${s.n_rec > 1 ? ', ' + s.n_rec + ' kayıt tek yer' : ''}</span><br>` : '')
    + `<span>Açılış saati: ${esc(d.facility.hours)}<br>Engelli erişimi: ${esc(d.facility.wheelchair)}</span><br>`
    + `<span class="badge">Veri güveni: ${esc(d.confidence_label)}</span>`;
}
