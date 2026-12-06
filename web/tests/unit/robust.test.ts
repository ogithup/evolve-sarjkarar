import { describe, expect, it } from 'vitest';
import { noisePasses, noiseSites, relLabel } from '../../src/lib/robust';

describe('reliability classes (config: reliability good 0.85, mid 0.60)', () => {
  it('calls a site kept in 85 % of the runs or more reliable', () => {
    expect(relLabel(0.85)).toBe('good');
    expect(relLabel(1)).toBe('good');
  });
  it('calls a site kept in 60 % up to 85 % of the runs medium', () => {
    expect(relLabel(0.849)).toBe('mid');
    expect(relLabel(0.6)).toBe('mid');
  });
  it('calls a site kept in fewer than 60 % of the runs disputed', () => {
    expect(relLabel(0.599)).toBe('low');
    expect(relLabel(0)).toBe('low');
  });
});

describe('per-site result of the data-noise test', () => {
  it('turns the kept counts into one row per site, in plan order', () => {
    expect(noiseSites([200, 144, 38], 200)).toEqual([
      { seq: 1, kept: 200, n: 200, rate: 1, label: 'good' },
      { seq: 2, kept: 144, n: 200, rate: 0.72, label: 'mid' },
      { seq: 3, kept: 38, n: 200, rate: 0.19, label: 'low' },
    ]);
  });
  it('gives no rows when the test has not run', () => {
    expect(noiseSites(undefined, 0)).toEqual([]);
    expect(noiseSites([0, 0], 0)).toEqual([]);
  });
});

describe('pass line of the data-noise test', () => {
  it('passes at a mean similarity of 0.70 and above', () => {
    expect(noisePasses(0.7)).toBe(true);
    expect(noisePasses(0.78)).toBe(true);
  });
  it('fails below 0.70', () => {
    expect(noisePasses(0.699)).toBe(false);
  });
});
