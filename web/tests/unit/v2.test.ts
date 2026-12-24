// #74-#77: six-step menu, Az / Orta / Çok levels, reason card badges, Güven rates. Contract mocks in src/mocks/.
import { describe, expect, it } from 'vitest';
import gerekce from '../../src/mocks/gerekce.json';
import guven from '../../src/mocks/guven.json';
import yerSec from '../../src/mocks/yerSec.json';
import { CRITERIA } from '../../src/lib/criteria';
import { levelWeights, levelsFromWeights, pct } from '../../src/lib/levels';
import { badge, rateOf } from '../../src/lib/v2';
import { OLD_VIEW, PERM, viewFor, W0 } from '../../src/store/app';
import tr from '../../src/i18n/tr.json';

describe('five-step menu (#74, Güven ve onay 24 Dec)', () => {
  it('analyst has exactly İlçe · Veri · Yer seç · Gerekçe kartı · Güven ve onay, without numbers', () => {
    expect(PERM.analist).toEqual(['ilce', 'veri', 'yersec', 'gerekce', 'guven']);
    const names = PERM.analist.map(v => (tr as Record<string, string>)['nav.' + v]);
    expect(names).toEqual(['İlçe', 'Veri', 'Yer seç', 'Gerekçe kartı', 'Güven ve onay']);
    expect(PERM.karar).toEqual(['gerekce', 'guven']);
    expect(viewFor('onay', PERM.analist)).toBe('guven');
    expect(viewFor('onay', PERM.karar)).toBe('guven');
  });
  it('old links open the new screens; the Uzman role is gone (24 Dec)', () => {
    for (const old of ['onem', 'uygunluk', 'plan']) expect(viewFor(old, PERM.analist)).toBe('yersec');
    for (const old of ['test', 'senaryo', 'gecmis']) expect(viewFor(old, PERM.analist)).toBe('guven');
    expect(PERM.uzman).toBeUndefined();
    expect(Object.keys(PERM)).toEqual(['analist', 'karar', 'saha', 'yonetici']);
    expect(viewFor('senaryo', PERM.karar)).toBe('guven');
    expect(viewFor('gecmis', PERM.yonetici)).toBe('guven');
    expect(viewFor('nothing', PERM.saha)).toBe('saha');
    expect(Object.keys(OLD_VIEW).sort()).toEqual(['gecmis', 'onay', 'onem', 'plan', 'senaryo', 'test', 'uygunluk']);
  });
  it('every role reaches every screen of its list (none unreachable)', () => {
    for (const [role, views] of Object.entries(PERM)) for (const v of views) expect(viewFor(v, PERM[role])).toBe(v);
  });
});

describe('Az / Orta / Çok (#70, #75)', () => {
  it('matches the server weights of the mockup', () => {
    const w = levelWeights(yerSec.cell ? { trafik: 'cok', nufus: 'cok', market: 'orta', anayol: 'orta', rakip: 'orta', arsa: 'az', elektrik: 'az' } : {});
    CRITERIA.forEach((k, q) => expect(w[q]).toBeCloseTo((yerSec.weights as Record<string, number>)[k], 3));
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(levelWeights({}).every(x => Math.abs(x - 1 / 7) < 1e-12)).toBe(true);
    expect(pct(w[0])).toBe('%21');
  });
  it('first click after the AHP weights starts from the nearest levels', () => {
    const lv = levelsFromWeights(W0);
    expect(lv.trafik).toBe('cok');      // 0.28
    expect(lv.arsa).toBe('az');         // 0.05
    expect(lv.anayol).toBe('orta');     // 0.12
  });
});

describe('reason card badges (#76)', () => {
  it('come only from the state of each row', () => {
    const b = gerekce.operator_checks.map(badge);
    expect(b.map(x => x.text)).toEqual(["Başkent EDAŞ'a sor", 'var', 'yeterli', '≥ 300 m', 'veri aranıyor']);
    expect(badge({ key: 'rival', state: 'warn' }).cls).toBe('warnb');
    expect(badge({ key: 'park', state: 'unknown' }).text).toBe('veri aranıyor');
  });
});

describe('Güven (#77)', () => {
  it('a test chip shows that test only, with the label the server gave', () => {
    const s4 = guven.robustness.sites[1];
    expect(rateOf(s4, 'weights_40')).toEqual({ rate: 0.4, label: 'tartismali' });
    expect(rateOf(s4, 'data_error')).toEqual({ rate: 0.7, label: 'orta' });
    expect(rateOf(s4, 'scenario')).toEqual({ rate: 0.91, label: 'guvenilir' });
    expect(rateOf({ rate: 0.5, label: 'tartismali' }, 'weights_40')).toEqual({ rate: 0.5, label: 'tartismali' });
  });
  it('the backtest warning follows the number, not a fixed text', () => {
    expect(guven.backtest.better_than_random).toBe(guven.backtest.hits > guven.backtest.random_mean);
  });
});
