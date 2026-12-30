import { describe, expect, it } from 'vitest';
import { answerKey, answerLine, answerPop, lastState, sahaBellCount, unreadCount } from '../../src/lib/field';

// #136: the field worker who sent a report hears when the analyst marks it Görüldü / Çözüldü
describe('answers to field reports (#136)', () => {
  it('the bell counts unopened requests and unread answers', () => {
    const reqs = [{ status: 'istendi' as const }, { status: 'acildi' as const }, { status: 'istendi' as const }];
    const ans = [{ unread: true }, { unread: false }, { unread: true }];
    expect(unreadCount(ans)).toBe(2);
    expect(sahaBellCount(reqs, ans)).toBe(4);
    expect(sahaBellCount([], [])).toBe(0);
  });

  it('a later mark is a new answer', () => {
    const a = answerKey({ id: 7, status: 'goruldu', status_at: '2026-12-30T16:00:00Z' });
    const b = answerKey({ id: 7, status: 'cozuldu', status_at: '2026-12-30T16:05:00Z' });
    expect(a).not.toBe(b);
    expect(answerKey({ id: 7, status: 'goruldu' })).toBe('7:goruldu:');
  });

  it('says what the analyst did', () => {
    expect(answerLine({ status: 'cozuldu' })).toBe('Analist “çözüldü” olarak işaretledi');
    expect(answerLine({ status: 'goruldu' })).toBe('Analist “görüldü” olarak işaretledi');
    expect(answerPop({ plan: 'P-272', seq: 4, status: 'cozuldu' })).toBe('P-272 / 4. yer · Çözüldü');
    expect(answerPop({ plan: 'P-272', seq: 4, status: 'goruldu' })).toBe('P-272 / 4. yer · Görüldü');
  });

  it('the row of Kontrol ettiklerim shows the state of the last report', () => {
    const base = { checked_at: null, sentence: 'Pano yok.' };
    expect(lastState(null)).toBe('');
    expect(lastState({ ...base, kind: 'ok', status: 'yeni' })).toBe('');                     // no problem: no answer expected
    expect(lastState({ ...base, kind: 'problem', status: 'yeni' })).toBe('Analist henüz bakmadı');
    expect(lastState({ ...base, kind: 'problem' })).toBe('Analist henüz bakmadı');            // an older API without status
    expect(lastState({ ...base, kind: 'unsuitable', status: 'goruldu', status_at: null })).toBe('Analist gördü');
    expect(lastState({ ...base, kind: 'problem', status: 'cozuldu', status_at: '2026-12-30T16:05:00Z' })).toMatch(/^Çözüldü \d\d\.12 \d\d:05$/);
  });
});
