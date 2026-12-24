import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { nf, t } from '../i18n';
import { SES_LEVEL_COLORS, SES_LEVELS } from '../lib/ses';
import { useApp } from '../store/app';

// ONB-05/06: district socio-economic score, province car figures and municipal rent notices. Shown, never scored.
const one = (v: number) => nf(v, v % 1 ? 1 : 0);
const low = (s: string) => s.toLocaleLowerCase('tr-TR');

export const useSes = () => useQuery({ queryKey: ['layer', 'ses'], queryFn: () => api('/layers/ses'), staleTime: 10 * 60_000 });
export const useLand = () => useQuery({ queryKey: ['layer', 'land_prices'], queryFn: () => api('/layers/land_prices'), staleTime: 10 * 60_000 });

/** Name of the district chosen on the İlçe screen (from /areas, the list the header chip also reads). */
export function useDistrictName(): string | undefined {
  const district = useApp(s => s.district);
  const q = useQuery({ queryKey: ['areas'], queryFn: () => api('/areas') });
  return q.data?.[district]?.name;
}

export function sesOf(data: any, name?: string): any | undefined {
  if (!data || !name) return undefined;
  return data.features?.find((f: any) => low(f.properties.district) === low(name))?.properties;
}

/** Score, A–E shares and SEGE-2022 rank of one district, and the province car figures. */
export function SocioBox(p: { name?: string }) {
  const q = useSes();
  const here = useDistrictName();
  const name = p.name ?? here;
  const d = sesOf(q.data, name);
  const prov = q.data?.province;
  if (q.isLoading) return <p className="hint">{t('app.loading')}</p>;
  return (
    <div className="socio">
      {d ? <>
        <div className="headrow"><b>{t('socio.title', { d: d.district })}</b><span className="tag">{t('socio.tag')}</span></div>
        <p className="big">{t('socio.score', { v: one(d.score) })}</p>
        <div className="sesbar" role="img" aria-label={SES_LEVELS.map((k, i) => `${'ABCDE'[i]} %${one(d.levels?.[k] ?? 0)}`).join(', ')}>
          {SES_LEVELS.map((k, i) => <span key={k} style={{ flex: `${d.levels?.[k] ?? 0} 0 0`, background: SES_LEVEL_COLORS[i], color: i < 2 ? '#fff' : '#1d1d1d' }}>
            {(d.levels?.[k] ?? 0) >= 7 ? `${'ABCDE'[i]} %${Math.round(d.levels[k])}` : ''}</span>)}
        </div>
        <p className="hint">{t('socio.levels')}</p>
        {d.sege_2022 && <p>{t('socio.sege', { r: d.sege_2022.rank, of: d.sege_2022.of, l: d.sege_2022.level })}</p>}
        <p className="hint">{t('socio.mahalle')} · <a href={d.url} target="_blank" rel="noopener">{t('socio.src')}</a>
          {d.sege_2022?.url && <> · <a href={d.sege_2022.url} target="_blank" rel="noopener">SEGE-2022</a></>}</p>
      </> : <p className="nodata">{t('socio.none', { d: name ?? '—' })}</p>}
      {prov && <div className="cars">
        <div className="headrow"><b>{t('socio.cars')}</b><span className="tag">{t('socio.carsTag')}</span></div>
        <p>{t('socio.carsLine', { n: nf(prov.cars), ev: nf(prov.ev_cars), s: nf(prov.ev_share, 2), p: prov.ev_period })}</p>
        {prov.cars_per_1000 && <p className="hint">{t('socio.per1000', { n: prov.cars_per_1000, y: prov.cars_per_1000_period })}</p>}
        <p className="hint">{t('socio.carsDistrict')} · <a href={prov.ev_url} target="_blank" rel="noopener">{t('socio.src')}</a></p>
      </div>}
    </div>
  );
}

/** Rent and land sale range of the district's municipal tender notices, with the province scale beside it. */
export function RentBox(p: { name?: string }) {
  const q = useLand();
  const here = useDistrictName();
  const name = p.name ?? here;
  if (q.isLoading) return <p className="hint">{t('app.loading')}</p>;
  const key = name && Object.keys(q.data?.by_district || {}).find(k => low(k) === low(name));
  const d = key ? q.data.by_district[key] : null;
  const row = (kind: 'kira' | 'satis') => {
    const s = d?.[kind];
    return <tr key={kind}><td>{t('rent.' + kind)}</td>
      <td>{s ? <><b>{one(s.min)} – {one(s.max)}</b> {s.unit}<br /><span className="hint">{t('rent.median', { m: one(s.median), n: s.n })}</span></>
        : <span className="tag">{t('rent.noNotice')}</span>}</td></tr>;
  };
  return (
    <div className="rent">
      <div className="headrow"><b>{t('rent.title', { d: name ?? '—' })}</b><span className="tag">{t('rent.tag')}</span></div>
      <table className="tbl mini"><tbody>
        {row('kira')}{row('satis')}
        {(q.data?.province_scale || []).map((s: any) => <tr key={s.what}><td>≈ {s.what}</td>
          <td>{one(s.value)} {s.unit} <span className="hint">({s.period})</span> <span className="tag">{s.label}</span></td></tr>)}
        <tr><td>{t('rent.tax')}</td><td><span className="tag">{q.data?.land_tax_value?.status ?? t('veri.searching')}</span>
          {q.data?.land_tax_value?.note && <span className="hint"> {q.data.land_tax_value.note}</span>}</td></tr>
      </tbody></table>
      <p className="hint">{t('rent.hint')}</p>
    </div>
  );
}
