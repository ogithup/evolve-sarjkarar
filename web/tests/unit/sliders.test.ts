import { describe, expect, it } from 'vitest';
import { LEVELS, clampCount } from '../../src/lib/levels';
import tr from '../../src/i18n/tr.json';

describe('#96 the suggestion count is a number box, 1 to 15', () => {
  it('takes a valid value', () => expect(clampCount('12', 5)).toBe(12));
  it('moves an out of range value to the nearest end', () => {
    expect(clampCount('0', 5)).toBe(1);
    expect(clampCount('-3', 5)).toBe(1);
    expect(clampCount('20', 5)).toBe(15);
  });
  it('keeps the last value for an empty or unreadable box, rounds a fraction', () => {
    expect(clampCount('', 7)).toBe(7);
    expect(clampCount('abc', 7)).toBe(7);
    expect(clampCount('4.6', 7)).toBe(5);
  });
});

describe('#96 no refresh button', () => {
  it('has no text that asks for it', () => {
    expect(Object.values(tr as Record<string, string>).filter(v => v.includes('Önerileri yenile'))).toEqual([]);
    expect(LEVELS).toHaveLength(3);
  });
});
