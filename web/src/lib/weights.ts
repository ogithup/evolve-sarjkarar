// Which weights the screens start with. In the demo every screen uses the experts' group weights from
// the first moment; here the store starts with W0, so the group weights are taken over when they
// arrive, unless the user chose weights by slider or by example, or the weights belong to a plan that
// was opened through a share link.

export type WeightSrc = 'ahp' | 'slider' | 'example' | 'levels';   // levels = Az / Orta / Çok on the Yer seç screen

/** The group weights to switch to, or null when nothing has to change. locked = keep what is there. */
export function startWeights(src: WeightSrc, current: number[], group: number[] | undefined, locked = false): number[] | null {
  if (locked || src !== 'ahp' || !group || group.length !== current.length) return null;
  return group.some((v, k) => Math.abs(v - current[k]) > 1e-12) ? group : null;
}
