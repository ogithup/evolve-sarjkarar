import { describe, expect, it } from 'vitest';
import { Answers, Task, at, day, dirUrl, inDistrict, inTaskTab, isOpenTask, openRequest, requestPop, requestSteps, shownRequest, isUnseen, noteStart, onePerSite, pinIcon, pinKind, previewSentence, reportKind, searchTasks, siteName, taskCounts, taskSections,
  unopenedCount, unseenCount, unseenElsewhere, visibleReports } from '../../src/lib/field';

const YES: Answers = { site_ok: true, open_24_7: true, accessible_parking: true, panel_near: true };
const LABELS = { dolu: 'Yer dolu / inşaat', girilemiyor: 'Girilemiyor', pano_yok: 'Pano yok', engelli_park_yok: 'Engelli park yok', diger: 'Diğer' };
const task = (o: Partial<Task>): Task => ({ plan_id: 1, plan: 'P-1', seq: 1, lonlat: [32.85, 39.9], neighbourhood: 'Ayrancı Mah.', cell: 'BK-45', charger: 'DC', kw: 120,
  stability: null, checked: false, mine: false, requested: false, requested_at: null, last: null, ...o });

describe('field reports (#128)', () => {
  it('a report is any Hayır, a chip or a note; Bilmiyorum alone is not', () => {
    expect(reportKind(YES, [], '')).toBe('ok');
    expect(reportKind({ ...YES, accessible_parking: null }, [], '  ')).toBe('ok');
    expect(reportKind({ ...YES, panel_near: false }, [], '')).toBe('problem');
    expect(reportKind(YES, ['girilemiyor'], '')).toBe('problem');
    expect(reportKind(YES, [], 'kapı kilitli')).toBe('problem');
    expect(reportKind({ ...YES, site_ok: false }, [], '')).toBe('unsuitable');
  });

  it('the preview says what the server will say', () => {
    expect(previewSentence({ ...YES, accessible_parking: null, panel_near: false }, ['pano_yok'], 'Otoparkta pano yok', LABELS)).toBe('Elektrik panosu yakın değil.');
    expect(previewSentence(YES, ['girilemiyor', 'pano_yok'], '', LABELS)).toBe('Girilemiyor. Pano yok.');
    expect(previewSentence({ ...YES, accessible_parking: false }, ['engelli_park_yok', 'diger'], '', LABELS)).toBe('Engelli park yeri yok. Başka bir sorun var.');
    expect(previewSentence(YES, [], 'girişte bariyer var', LABELS)).toBe('Not bırakıldı.');
    expect(previewSentence(YES, [], '', LABELS)).toBe('Sorun yok.');
    expect(previewSentence({ ...YES, site_ok: false }, ['dolu'], '', LABELS))
      .toBe('Yer uygun değil: yer dolu / inşaat. Bu kare artık elenen alan; plan “veri değişti” olarak işaretlendi.');
  });

  it('pin kinds: orange for a new problem, red for an unsuitable site, grey once seen', () => {
    expect(pinKind({ kind: 'problem', status: 'yeni' })).toBe('new');
    expect(pinKind({ kind: 'unsuitable', status: 'yeni' })).toBe('bad');
    expect(pinKind({ kind: 'unsuitable', status: 'goruldu' })).toBe('seen');
    expect(pinKind({ kind: 'problem', status: 'cozuldu' })).toBe('seen');
    expect(pinKind({ kind: 'ok', status: 'yeni' })).toBe('ok');
    expect([pinIcon({ kind: 'problem' }), pinIcon({ kind: 'unsuitable' }), pinIcon({ kind: 'ok' })]).toEqual(['!', '✕', '✓']);
  });

  it('the count and the map leave out "sorun yok" unless asked for', () => {
    const list = [{ kind: 'problem', status: 'yeni' }, { kind: 'unsuitable', status: 'goruldu' }, { kind: 'ok', status: 'yeni' }] as const;
    expect(unseenCount([...list])).toBe(1);
    expect(isUnseen(list[2])).toBe(false);
    expect(visibleReports([...list], { seen: false, ok: false })).toEqual([list[0]]);
    expect(visibleReports([...list], { seen: true, ok: false })).toEqual([list[0], list[1]]);
    expect(visibleReports([...list], { seen: false, ok: true })).toEqual([list[0], list[2]]);
  });

  it('#131: the bell counts every district, the map takes the open one and says how many are new elsewhere', () => {
    const r = (id: number, district_idx: number | null, status: 'yeni' | 'goruldu', kind: 'problem' | 'ok' = 'problem') => ({ id, district_idx, status, kind });
    const list = [r(1, 6, 'yeni'), r(2, 6, 'goruldu'), r(3, 24, 'yeni'), r(4, 24, 'yeni', 'ok'), r(5, 3, 'yeni'), r(6, null, 'yeni')];
    expect(unseenCount(list)).toBe(4);
    expect(inDistrict(list, 24).map(x => x.id)).toEqual([3, 4]);
    expect(unseenCount(inDistrict(list, 24))).toBe(1);
    expect(unseenElsewhere(list, 24)).toBe(3);
    expect(unseenElsewhere(list, 6)).toBe(3);
    expect(inDistrict(list, 11)).toEqual([]);
    expect(siteName({ plan: 'P-193', seq: 2, neighbourhood: 'Ayrancı Mah.', district_name: 'Çankaya' })).toBe('P-193 / 2. yer (Ayrancı) · Çankaya');
  });

  it('a site checked twice gets one pin: its newest unseen report, else its newest', () => {
    const r = (id: number, seq: number, status: 'yeni' | 'goruldu') => ({ id, plan_id: 1, seq, kind: 'problem' as const, status });
    expect(onePerSite([r(5, 1, 'goruldu'), r(4, 1, 'yeni'), r(3, 1, 'yeni'), r(2, 2, 'goruldu'), r(1, 2, 'goruldu')]).map(x => x.id)).toEqual([4, 2]);
  });

  it('names the site and cuts a long note', () => {
    expect(siteName({ plan: 'P-193', seq: 2, neighbourhood: 'Ayrancı Mah.' })).toBe('P-193 / 2. yer (Ayrancı)');
    expect(siteName({ plan: 'P-193', seq: 2, neighbourhood: null })).toBe('P-193 / 2. yer');
    expect(noteStart('')).toBe('');
    expect(noteStart('Otoparkta pano yok; en yakın trafo karşı caddede, yaklaşık 250 m.', 20)).toBe('“Otoparkta pano yok;…”');
    expect(dirUrl([32.85, 39.9])).toBe('https://www.google.com/maps/dir/?api=1&destination=39.9,32.85');
    const noon = new Date(2026, 11, 30, 14, 5).toISOString();
    expect(at(noon)).toBe('30.12 14:05');
    expect(day(noon)).toBe('30.12');
    expect(at(null)).toBe('');
  });

  it('task list: asked first, big plans folded, sent ones apart', () => {
    const list = [task({ seq: 2, requested: true }), task({ plan_id: 2, plan: 'P-2', seq: 1 }), task({ plan_id: 2, plan: 'P-2', seq: 2, checked: true, mine: true }),
      ...[4, 1, 3, 2].map(seq => task({ plan_id: 3, plan: 'P-3', seq })), task({ plan_id: 4, plan: 'P-4', seq: 1, queued: true })];
    const s = taskSections(list);
    expect(s.requested.map(x => x.seq)).toEqual([2]);
    expect(s.single.map(x => x.plan)).toEqual(['P-2']);
    expect(s.folded.map(g => [g.plan, g.tasks.map(x => x.seq)])).toEqual([['P-3', [1, 2, 3, 4]]]);
    expect(s.done.map(x => x.plan)).toEqual(['P-2', 'P-4']);
    expect(taskCounts(list)).toEqual({ bekleyen: 6, benim: 2, tumu: 8 });
    expect(inTaskTab(list[7], 'bekleyen')).toBe(false);
  });

  it('#133: a site asked again after a check is open work again and leads the list', () => {
    const list = [task({ seq: 1, checked: true, mine: true }), task({ seq: 2, checked: true, mine: true, requested: true, request_id: 7 }),
      task({ seq: 3, requested: true, request_id: 8 }), task({ seq: 4 }), task({ seq: 5, requested: true, queued: true })];
    const s = taskSections(list);
    expect(s.requested.map(x => x.seq)).toEqual([2, 3]);
    expect(s.single.map(x => x.seq)).toEqual([4]);
    expect(s.done.map(x => x.seq)).toEqual([1, 5]);
    expect(isOpenTask(list[1])).toBe(true);
    expect(taskCounts(list)).toEqual({ bekleyen: 3, benim: 3, tumu: 5 });
  });

  it('#133: the request shown on the analyst row and its three steps', () => {
    const r = (id: number, seq: number, status: 'istendi' | 'acildi' | 'kontrol_edildi' | 'geri_alindi') =>
      ({ id, seq, status, requested_at: 'a', opened_at: status === 'istendi' ? null : 'b', done_at: status === 'kontrol_edildi' ? 'c' : null });
    const list = [r(1, 2, 'kontrol_edildi'), r(2, 2, 'geri_alindi'), r(3, 2, 'acildi'), r(4, 3, 'kontrol_edildi'), r(5, 4, 'geri_alindi'), r(6, 5, 'istendi')];
    expect(openRequest(list, 2)?.id).toBe(3);
    expect(shownRequest(list, 2)?.id).toBe(3);
    expect(openRequest(list, 3)).toBeUndefined();
    expect(shownRequest(list, 3)?.id).toBe(4);
    expect(shownRequest(list, 4)).toBeUndefined();
    expect(unopenedCount(list)).toBe(1);
    expect(requestSteps(list[5]).map(x => [x.key, x.done, x.now, x.at])).toEqual([['istendi', true, true, 'a'], ['acildi', false, false, null], ['kontrol_edildi', false, false, null]]);
    expect(requestSteps(list[2]).map(x => [x.done, x.now])).toEqual([[true, false], [true, true], [false, false]]);
    expect(requestSteps(list[0]).map(x => [x.done, x.now])).toEqual([[true, false], [true, false], [true, true]]);
    // a check sent without opening the request first: the last step is done, the middle one has no time
    expect(requestSteps({ status: 'kontrol_edildi', requested_at: 'a', opened_at: null, done_at: 'c' }).map(x => x.at)).toEqual(['a', null, 'c']);
  });

  it('#135: the pop-up for a new request shows the start of the note', () => {
    const r = { plan: 'P-193', seq: 2, neighbourhood: 'Ayrancı Mah.', district_name: 'Çankaya', note: 'test: girişi ve panoyu kontrol et' };
    expect(requestPop(r)).toEqual({ where: 'P-193 / 2. yer · Ayrancı · Çankaya', note: '“test: girişi ve panoyu kontrol et”' });
    const long = 'Otoparkın girişi arka sokaktan; panoyu, engelli park yerini ve gece aydınlatmasını da kontrol et.';
    expect(requestPop({ ...r, note: long }).note).toBe('“' + long.slice(0, 60).trimEnd() + '…”');
    expect(requestPop({ ...r, note: null }).note).toBe('');
    expect(requestPop({ ...r, note: '   ', neighbourhood: null }).where).toBe('P-193 / 2. yer · Çankaya');
    expect(requestPop({ ...r, note: '   ' }).note).toBe('');
  });

  it('search ignores case and Turkish letters', () => {
    const list = [task({}), task({ plan: 'P-271', seq: 4, neighbourhood: 'Kızılay Mah.', cell: 'AC-07' })];
    expect(searchTasks(list, 'ayranci').length).toBe(1);
    expect(searchTasks(list, 'KIZILAY p-271')[0].seq).toBe(4);
    expect(searchTasks(list, 'ac-07').length).toBe(1);
    expect(searchTasks(list, '  ').length).toBe(2);
    expect(searchTasks(list, 'çukurambar').length).toBe(0);
  });
});
