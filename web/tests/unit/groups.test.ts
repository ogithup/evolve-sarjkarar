// "Neye önem veriyorsun?" in three groups (24 Dec): balanced start, presets, and sentences against the start.
import { describe, expect, it } from 'vitest';
import { BALANCED, GROUPS, PRESETS, critChange, groupShare, presetOf, ratioWord, summary, whySentence } from '../../src/lib/groups';
import { CRITERIA } from '../../src/lib/criteria';
import { levelWeights } from '../../src/lib/levels';

describe('groups', () => {
  it('cover every criterion exactly once', () => {
    expect(GROUPS.flatMap(g => g.crit).sort()).toEqual([...CRITERIA].sort());
  });
  it('balanced start gives every criterion the same weight; Müşteri has 3 of 7', () => {
    const w = levelWeights(BALANCED);
    expect(new Set(w.map(x => x.toFixed(6))).size).toBe(1);
    expect(groupShare(w, GROUPS[0])).toBeCloseTo(3 / 7);
  });
  it('knows its presets and calls anything else Özel', () => {
    expect(presetOf(BALANCED)).toBe('dengeli');
    expect(presetOf({})).toBe('dengeli');
    expect(presetOf(PRESETS.kaz)).toBe('kaz');
    expect(presetOf({ ...BALANCED, nufus: 'cok' })).toBe('ozel');
  });
});

describe('sentences against the start', () => {
  it('say nothing under an untouched slider', () => {
    expect(critChange('nufus', BALANCED)).toBeNull();
  });
  it('name the group mates a raised criterion now outweighs', () => {
    const s = critChange('nufus', { ...BALANCED, nufus: 'cok' })!;
    expect(s).toContain('Trafik, Market / AVM');
    expect(s).toContain('Kalabalık mahalleler');
  });
  it('lowered criterion: less weight and its effect', () => {
    expect(critChange('arsa', { ...BALANCED, arsa: 'az' })).toMatch(/daha az dikkate.*Pahalı/);
  });
  it('balanced: data only', () => {
    expect(summary(BALANCED)).toMatch(/eşit önemde/);
  });
  it('one raise and one cut: group heavier, ratio in words', () => {
    const s = summary({ ...BALANCED, nufus: 'cok', arsa: 'az' });
    expect(s).toMatch(/Müşteri tarafı ağır basıyor/);
    expect(s).toMatch(/Kazanç tarafı daha az/);
    expect(s).toMatch(/Nüfus artık Arsa \/ otopark maliyeti ölçütünden çok daha önemli/);
  });
  it('preset Kurulum: the others lose, no ratio with ties', () => {
    const s = summary(PRESETS.kur);
    expect(s).toMatch(/Kurulum tarafı ağır basıyor; Müşteri ve Kazanç tarafı daha az/);
    expect(s).not.toMatch(/ölçütünden/);
  });
  it('tells how many suggestions are new', () => {
    expect(summary({ ...BALANCED, trafik: 'az' }, { k: 2, n: 5 })).toMatch(/2 yeni yer/);
    expect(summary({ ...BALANCED, trafik: 'az' }, { k: 0, n: 5 })).toMatch(/aynı/);
  });
  it('ratio words', () => {
    expect(ratioWord(3)).toBe('çok daha önemli');
    expect(ratioWord(2)).toBe('daha önemli');
    expect(ratioWord(1.2)).toBe('biraz daha önemli');
  });
});

describe('why is the chosen kare not first', () => {
  it('eliminated: the reason, no scores', () => {
    const s = whySentence({ mask_reason: 'park / orman / yeşil alan (OSM)', main_diff: [['nufus', -12]] }, false);
    expect(s).toMatch(/elendi \(park/);
    expect(s).not.toMatch(/\d+ puan/);
  });
  it('below the threshold: the two criteria that cost most, in words', () => {
    expect(whySentence({ main_diff: [['nufus', -12], ['trafik', -4], ['anayol', -3]] }, true, 40))
      .toBe('Puanı 40 eşiğinin altında kaldı; en çok Nüfus ve Trafik açısından en iyi öneriden geride.');
  });
});
