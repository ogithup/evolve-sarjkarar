import { createContext, useContext, type ReactNode } from 'react';
import { splitPlaces, type Place, type Places } from '../lib/places';

type Ctx = { places?: Places | null; show: (p: Place, key: string) => void };
const PlaceCtx = createContext<Ctx | null>(null);

/** Sentences inside this provider get their places as links (24 Dec). */
export function PlaceLinks(p: Ctx & { children: ReactNode }) {
  return <PlaceCtx.Provider value={{ places: p.places, show: p.show }}>{p.children}</PlaceCtx.Provider>;
}

/** One sentence; "en yakın trafo", "ana yola", "Market" ... become underlined buttons that show the place on the map. */
export function Linked(p: { text: string }) {
  const c = useContext(PlaceCtx);
  if (!c?.places) return <>{p.text}</>;
  return <>{splitPlaces(p.text, c.places).map((s, n) => s.key
    ? <button key={n} type="button" className="placelink" title={c.places![s.key]!.label}
      onClick={e => { e.stopPropagation(); c.show(c.places![s.key!]!, s.key!); }}>{s.text}</button>
    : <span key={n}>{s.text}</span>)}</>;
}
