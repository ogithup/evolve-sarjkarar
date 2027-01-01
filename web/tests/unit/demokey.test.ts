import { describe, expect, it } from 'vitest';
import { keyOf as recKey } from '../../tools/demo-key.mjs';
import { PRE } from '../../tools/demo-presets.mjs';
import { PRESETS } from '../../src/lib/groups';
import { keyOf } from '../../src/demo/key';

// The recorder (tools/) and the demo engine (src/demo/) must build the same key for a request, and the recorder
// must use the same four importance sets as the Yer seç screen.
describe('demo recording keys', () => {
  const cases: [string, string, string, any][] = [
    ['analist', 'GET', '/plans', undefined],
    ['analist', 'GET', '/plans?state=a,b&q=x', undefined],
    ['analist', 'POST', '/yer-sec', { radius_m: 1000, levels: { b: 'orta', a: 'az' }, cell_id: '5', count: 5 }],
    ['karar', 'GET', '/layers/poi?bbox=1,2,3,4&src=x', undefined],
    ['anon', 'POST', '/auth/login', '{"role":"analist","pseudonym":"x"}'],
  ];
  it('agree', () => { for (const [r, m, p, b] of cases) expect(keyOf(r, m, p, b)).toBe(recKey(r, m, p, b)); });
  it('do not depend on the order of the body fields or the query', () => {
    expect(keyOf('a', 'POST', '/x?b=1&a=2', { y: 1, x: [2, { d: 1, c: 2 }] })).toBe(keyOf('a', 'POST', '/x?a=2&b=1', { x: [2, { c: 2, d: 1 }], y: 1 }));
  });
  it('the recorder presets are the screen presets', () => { expect(PRE).toEqual(PRESETS); });
});
