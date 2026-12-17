// The work window: what makes a chosen cell or a cached grid belong to it (#90, #91).

export type Area = { district: number; windowRank: number; cellM: number; center: [number, number] | null };

const KEYS = ['district', 'windowRank', 'cellM', 'center'] as const;

/** True when the change moves to another district, window, cell size or centre: cell numbers mean something else there. */
export function clearsCell(prev: Area, patch: Partial<Area>): boolean {
  return KEYS.some(k => k in patch && JSON.stringify(patch[k]) !== JSON.stringify(prev[k]));
}

/** True when two grid query keys differ only in their last part, the ignored stations. */
export function keepsGrid(prevKey: readonly unknown[], key: readonly unknown[]): boolean {
  return JSON.stringify(prevKey.slice(0, -1)) === JSON.stringify(key.slice(0, -1));
}
