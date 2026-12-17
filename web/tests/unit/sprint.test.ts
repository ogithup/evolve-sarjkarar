import { describe, expect, it } from 'vitest';
import { cellAreaLabel, CRITERIA, CRIT_COLOR, rampOf, TOPICS } from '../../src/lib/criteria';
import { areaM2, distanceM, fmtArea, fmtDistance, lengthM } from '../../src/lib/geo';
import { moneyBody, moneyText } from '../../src/lib/money';
import { donutHtml, parseSockets, stationCardHtml } from '../../src/lib/station';

describe('criterion colours and topics (ONB-12, 15)', () => {
  it('gives every criterion its own colour and exactly one topic', () => {
    expect(new Set(CRITERIA.map(c => CRIT_COLOR[c])).size).toBe(7);
    expect(TOPICS.flatMap(g => g.crit).sort()).toEqual([...CRITERIA].sort());
    const r = rampOf('#000000');
    expect(r).toHaveLength(6);
    expect(r[5]).toBe('#000000');
  });
  it('states the real cell area for every cell size (ONB-14)', () => {
    expect(cellAreaLabel(100)).toBe('1 kare = 100 m × 100 m = 1 ha');
    expect(cellAreaLabel(50)).toContain('0,25 ha');
    expect(cellAreaLabel(250)).toContain('6,25 ha');
  });
});

describe('measuring', () => {
  it('measures a 100 m square and a line', () => {
    const d = 100 / 111195;
    const k = Math.cos(39.9 * Math.PI / 180);
    const sq: [number, number][] = [[32.8, 39.9], [32.8 + d / k, 39.9], [32.8 + d / k, 39.9 + d], [32.8, 39.9 + d]];
    expect(areaM2(sq)).toBeGreaterThan(9950);
    expect(areaM2(sq)).toBeLessThan(10050);
    expect(distanceM(sq[0], sq[3])).toBeCloseTo(100, 0);
    expect(lengthM([sq[0], sq[3], sq[2]])).toBeCloseTo(200, 0);
    expect(areaM2(sq.slice(0, 2))).toBe(0);
    expect(fmtArea(500)).toBe('500 m²');
    expect(fmtArea(25000)).toBe('2,50 ha');
    expect(fmtDistance(1500)).toBe('1,50 km');
  });
});

describe('money form (ONB-07)', () => {
  it('sends only what was typed', () => {
    expect(moneyBody(120, { capex_per_kw_tl: '1000', tariff_tl_per_kwh: '8,5', opex_share_of_capex: '', sessions_per_day: 'abc', discount_rate: '-1' }))
      .toEqual({ kw: 120, capex_per_kw_tl: 1000, tariff_tl_per_kwh: 8.5 });
  });
  it('says the value is missing instead of zero', () => {
    expect(moneyText('capex_tl', null)).toBe('veri aranıyor');
    expect(moneyText('capex_tl', 170000)).toBe('170.000 ₺');
    expect(moneyText('irr', 0.125)).toBe('%12,5');
  });
});

describe('station card v2 and cluster ring', () => {
  it('offers to ignore a station with a reason, or to count it again', () => {
    const p = { seq: 42, sockets: '2 × DC CCS 160 kW · 2 × AC Type 2 22 kW' };
    expect(stationCardHtml(p, false, true)).toContain('data-act="ignore"');
    expect(stationCardHtml(p, false, true)).toContain('2 × DC CCS');
    expect(stationCardHtml(p, false, true)).toContain('AC fiyat');
    expect(stationCardHtml(p, true, true)).not.toContain('data-act="ignore"');
    expect(stationCardHtml(p, true, true)).toContain('data-act="count"');
    expect(stationCardHtml({ seq: 0 }, false, true)).not.toContain('data-act');
    expect(stationCardHtml({ seq: 1, name: '<img src=x>' }, false, true)).not.toContain('<img');
  });
  it('shows only information without the rival block (#84)', () => {
    const p = { seq: 42, sockets: '2 × DC CCS 160 kW' };
    for (const ignored of [false, true]) {
      const h = stationCardHtml(p, ignored, false);
      expect(h).toContain('2 × DC CCS');
      expect(h).not.toContain('data-act');
      expect(h).not.toContain('Göz ardı');
    }
    expect(stationCardHtml(p, false, true)).toContain('rakip puanına katılmaz');
  });
  it('groups the sockets by current and plug type, DC first', () => {
    expect(parseSockets('1 × AC Type 2 22 kW · 1 × AC Type 2 20 kW · 1 × DC CCS 30 kW')).toEqual([
      { cur: 'DC', type: 'CCS', count: 1, kw: ['30'] }, { cur: 'AC', type: 'Type 2', count: 2, kw: ['22', '20'] }]);
    expect(parseSockets(undefined)).toEqual([]);
  });
  it('splits the ring into DC and AC shares', () => {
    expect(donutHtml(4, 1, 2)).toContain('#E4600F 0 90deg');
    expect(donutHtml(4, 1, 2)).toContain('#27907B 90deg 270deg');
  });
});
