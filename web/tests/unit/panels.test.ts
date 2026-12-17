import { describe, expect, it } from 'vitest';
import { filterAssumptions, filterPlans, toggle } from '../../src/lib/filters';

const plans = [
  { code: 'P-36', created_at: '2026-12-12T18:47:00', district_name: 'Çankaya' },
  { code: 'P-7', created_at: '2026-12-10T09:02:00', district_name: 'Keçiören' },
];
const codes = (q: string) => filterPlans(plans, q).map(p => p.code);

describe('plan search on the approval screen (#48)', () => {
  it('finds by plan id, date and district, ignoring case', () => {
    expect(codes('p-36')).toEqual(['P-36']);
    expect(codes('10.12')).toEqual(['P-7']);
    expect(codes('2026-12-12')).toEqual(['P-36']);
    expect(codes('KEÇİ')).toEqual(['P-7']);
    expect(codes('  ')).toEqual(['P-36', 'P-7']);
    expect(codes('yok')).toEqual([]);
  });
});

describe('assumption filter (#48)', () => {
  const items = ['onayli', 'varsayim', 'dogrulanmadi', 'veri_yok'].map(status => ({ status }));
  it('shows all, only the approved, or everything not approved', () => {
    expect(filterAssumptions(items, 'all')).toHaveLength(4);
    expect(filterAssumptions(items, 'approved').map(a => a.status)).toEqual(['onayli']);
    expect(filterAssumptions(items, 'open').map(a => a.status)).toEqual(['varsayim', 'dogrulanmadi', 'veri_yok']);
  });
});

describe('hidden panels (#48)', () => {
  it('hides and shows one panel without touching the others', () => {
    expect(toggle(['veri.left'], 'ilce.left')).toEqual(['veri.left', 'ilce.left']);
    expect(toggle(['veri.left', 'ilce.left'], 'veri.left')).toEqual(['ilce.left']);
  });
});
