import { CRITERION_COLOR_MAP, CRITERION_UNIT_MAP, isValidCellValue, prepareLayerGridData, sanitizeCellArray } from "../../src/lib/layers";
import { describe, expect, it } from 'vitest';
import { cellValues, onlyEligible } from '../../src/lib/layers';

describe('a value layer limited to the cells that can host a station', () => {
  it('keeps the value of eligible cells and marks the others as having none', () => {
    const v = onlyEligible(Float32Array.from([0.5, 0, 1, 0.25]), Uint8Array.from([1, 1, 0, 0]));
    expect(Array.from(v)).toEqual([0.5, 0, -1, -1]);
  });
});

// four cells, the third lies outside the district
const n = 4;
const crit = new Float32Array(7 * n);
crit.set([0.2, 0.9, 0.5, 0], 1 * n);          // criterion 1 (nüfus)
const g = { n, inside: Uint8Array.from([1, 1, 0, 1]), crit, conf: Float32Array.from([0.5, 0.75, 0.25, 1]),
  demand: Float32Array.from([0.1, 0.4, 0.3, 0]) };

describe('values of one cell layer for the data map (0..1, −1 = no value)', () => {
  it('returns one criterion, leaving out cells outside the district', () => {
    const v = cellValues(g, 'k1')!;
    expect(Array.from(v)).toEqual([0.2, 0.9, -1, 0].map(Math.fround));
  });
  it('returns the data confidence', () => {
    expect(Array.from(cellValues(g, 'conf')!)).toEqual([0.5, 0.75, -1, 1]);
  });
  it('scales the demand so that the largest cell inside the district is 1', () => {
    expect(Array.from(cellValues(g, 'demand')!)).toEqual([0.25, 1, -1, 0]);
  });
  it('gives nothing for an unknown layer', () => {
    expect(cellValues(g, 'nope')).toBeNull();
    expect(cellValues(g, 'k7')).toBeNull();
  });
  it('gives nothing for the demand when the grid carries none', () => {
    expect(cellValues({ ...g, demand: undefined }, 'demand')).toBeNull();
  });
});

describe("grid color/unit maps and cell sanitization", () => {
  it("provides color and unit mappings for criteria", () => {
    expect(CRITERION_COLOR_MAP.k0).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(CRITERION_UNIT_MAP.k0).toContain("0-1");
  });

  it("validates and sanitizes cell arrays with NaN or Infinity", () => {
    expect(isValidCellValue(0.5)).toBe(true);
    expect(isValidCellValue(NaN)).toBe(false);
    expect(isValidCellValue(Infinity)).toBe(false);
    expect(isValidCellValue(-0.1)).toBe(false);

    const raw = new Float32Array([0.2, NaN, Infinity, -2, 0.9]);
    const clean = sanitizeCellArray(raw);
    expect(clean[0]).toBeCloseTo(0.2, 5);
    expect(clean[1]).toBe(-1);
    expect(clean[2]).toBe(-1);
    expect(clean[3]).toBe(-1);
    expect(clean[4]).toBeCloseTo(0.9, 5);
  });
});

describe("prepareLayerGridData", () => {
  it("combines criterion color, unit, scale label, and sanitized values", () => {
    const res = prepareLayerGridData("k0", new Float32Array([0.4, NaN, 0.8]));
    expect(res.color).toBe(CRITERION_COLOR_MAP.k0);
    expect(res.unit).toBe(CRITERION_UNIT_MAP.k0);
    expect(res.gridScaleLabel).toBe("1 kare = 100 m × 100 m = 1 ha");
    expect(res.values[0]).toBeCloseTo(0.4, 5);
    expect(res.values[1]).toBe(-1);
    expect(res.values[2]).toBeCloseTo(0.8, 5);
    expect(res.stats.validCount).toBe(2);
    expect(res.stats.min).toBeCloseTo(0.4, 5);
    expect(res.stats.max).toBeCloseTo(0.8, 5);
  });
});
