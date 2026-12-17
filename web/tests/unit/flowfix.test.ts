import { describe, expect, it } from 'vitest';
import { clearsCell, keepsGrid } from '../../src/lib/area';
import tr from '../../src/i18n/tr.json';

const at = { district: 6, windowRank: 0, cellM: 100, center: null as [number, number] | null };

describe('#93 the button says what it does', () => {
  it('does not promise to save', () => expect((tr as Record<string, string>)['gk.toOnay']).toBe('Onaya geç →'));
});

describe('#91 the chosen cell belongs to one work window', () => {
  it('is cleared when district, window, cell size or centre changes', () => {
    for (const patch of [{ district: 3 }, { windowRank: 1 }, { cellM: 50 }, { center: [32.8, 39.9] as [number, number] }])
      expect(clearsCell(at, patch)).toBe(true);
  });
  it('stays when nothing about the window changes', () => {
    expect(clearsCell(at, {})).toBe(false);
    expect(clearsCell(at, { district: 6, center: null })).toBe(false);
  });
});

describe('#90 the ignore list is part of the grid', () => {
  it('keeps the old grid on screen only while the ignore list alone changes', () => {
    const key = ['grid', 6, 0, 100, 'seffaf', '', '12'];
    expect(keepsGrid(['grid', 6, 0, 100, 'seffaf', '', ''], key)).toBe(true);
    expect(keepsGrid(['grid', 3, 0, 100, 'seffaf', '', '12'], key)).toBe(false);
  });
});
