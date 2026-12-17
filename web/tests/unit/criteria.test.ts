import { describe, expect, it } from 'vitest';
import { criteriaLook, CRITERIA, CRIT_COLOR, SHORT_UNIT, TOPICS } from '../../src/lib/criteria';

describe('criterion colours, units and topics from /criteria/meta', () => {
  it('takes colour, unit and topic from the endpoint', () => {
    const look = criteriaLook({ criteria: [{ key: 'nufus', color: '#000000', unit: 'hane (400 m yarıçap)', topic: 'money' }] });
    expect(look.color.nufus).toBe('#000000');
    expect(look.unit.nufus).toBe('hane');
    expect(look.topics.find(g => g.key === 'money')!.crit).toEqual(['nufus', 'arsa']);
    expect(look.topics.find(g => g.key === 'people')!.crit).toEqual([]);
  });
  it('falls back to the built-in values without an answer', () => {
    const look = criteriaLook(undefined);
    expect(look.color).toEqual(CRIT_COLOR);
    expect(look.unit).toEqual(SHORT_UNIT);
    expect(look.topics).toEqual(TOPICS);
  });
  it('falls back field by field and never loses a criterion', () => {
    const look = criteriaLook({ criteria: [{ key: 'trafik', color: 'red', topic: 'nowhere' }] });
    expect(look.color.trafik).toBe(CRIT_COLOR.trafik);
    expect(look.unit.trafik).toBe(SHORT_UNIT.trafik);
    expect(look.topics.flatMap(g => g.crit).sort()).toEqual([...CRITERIA].sort());
  });
});
