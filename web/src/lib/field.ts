import { create } from 'zustand';
import { t } from '../i18n';

// Field reports (#128): the field worker's task list and form, the analyst's bell and the pins on the Veri map.

export type Tri = boolean | null;                         // Evet / Hayır / Bilmiyorum
export const ANSWERS = ['site_ok', 'open_24_7', 'accessible_parking', 'panel_near'] as const;
export type Answers = Record<(typeof ANSWERS)[number], Tri>;
export type ReportKind = 'unsuitable' | 'problem' | 'ok';
export type Status = 'yeni' | 'goruldu' | 'cozuldu';
export type Report = { id: number; plan_id: number; plan: string; seq: number; lonlat: [number, number]; neighbourhood: string | null;
  district_idx: number | null; district_name: string | null;
  cell: string; answers: Answers; issues: string[]; issue_labels: string[]; note: string | null; has_photo: boolean;
  checked_at: string | null; by: string | null; status: Status; status_by: string | null; status_at?: string | null; kind: ReportKind; sentence: string };
export type Task = { plan_id: number; plan: string; seq: number; lonlat: [number, number]; neighbourhood: string | null; cell: string;
  district_name?: string | null; request_id?: number | null; request_note?: string | null;
  charger: string | null; kw: number | null; stability: number | null; checked: boolean; mine: boolean; requested: boolean;
  requested_at: string | null; last: TaskLast | null; queued?: boolean };
/** The last check of a site; status* = what the analyst did with it (#136). */
export type TaskLast = { checked_at: string | null; kind: ReportKind; sentence: string; status?: Status; status_at?: string | null; status_by?: string | null };
export type IssueKind = { key: string; label: string };

// Field requests (#133): the analyst asks for a check of one suggestion; the field worker opens it and answers with a check.
export type ReqStatus = 'istendi' | 'acildi' | 'kontrol_edildi' | 'geri_alindi';
export type FieldRequest = { id: number; plan_id: number; seq: number; note: string | null; status: ReqStatus; by: string | null;
  requested_at: string | null; opened_at: string | null; done_at: string | null };
/** A request as the field worker's bell lists it. */
export type Req = FieldRequest & { plan: string; lonlat: [number, number]; neighbourhood: string | null; district_idx: number | null;
  district_name: string | null; cell: string; charger: string | null; kw: number | null };
export const isOpenReq = (r: Pick<FieldRequest, 'status'>) => r.status === 'istendi' || r.status === 'acildi';
/** The open request of a suggestion, if any; the list comes oldest first and a site has at most one open request. */
export const openRequest = <T extends Pick<FieldRequest, 'seq' | 'status'>>(list: T[], seq: number): T | undefined =>
  list.filter(r => r.seq === seq && isOpenReq(r)).at(-1);
/** The request to show on the analyst's row: the open one, else the last one that was answered by a check. */
export const shownRequest = <T extends Pick<FieldRequest, 'seq' | 'status'>>(list: T[], seq: number): T | undefined =>
  openRequest(list, seq) ?? list.filter(r => r.seq === seq && r.status === 'kontrol_edildi').at(-1);
export const unopenedCount = (list: Pick<FieldRequest, 'status'>[]) => list.filter(r => r.status === 'istendi').length;
export type Step = { key: 'istendi' | 'acildi' | 'kontrol_edildi'; done: boolean; now: boolean; at: string | null };
/** İstendi -> Saha görevlisi açtı -> Kontrol edildi. A check sent without opening the request first skips the middle time. */
export function requestSteps(r: Pick<FieldRequest, 'status' | 'requested_at' | 'opened_at' | 'done_at'>): Step[] {
  const n = r.status === 'kontrol_edildi' ? 3 : r.status === 'acildi' ? 2 : 1;
  return [{ key: 'istendi', done: true, now: n === 1, at: r.requested_at }, { key: 'acildi', done: n >= 2, now: n === 2, at: r.opened_at },
    { key: 'kontrol_edildi', done: n === 3, now: n === 3, at: r.done_at }];
}

// Answers to field reports (#136): the field worker who sent a report hears when the analyst marks it Görüldü / Çözüldü.
export type Answer = Report & { unread: boolean };
/** One answer, so that a later mark (görüldü -> çözüldü) counts as new. */
export const answerKey = (r: Pick<Report, 'id' | 'status'> & { status_at?: string | null }) => `${r.id}:${r.status}:${r.status_at ?? ''}`;
export const unreadCount = (list: Pick<Answer, 'unread'>[]) => list.filter(r => r.unread).length;
/** The field worker's bell: requests not opened yet + answers not read yet. */
export const sahaBellCount = (reqs: Pick<FieldRequest, 'status'>[], answers: Pick<Answer, 'unread'>[]) => unopenedCount(reqs) + unreadCount(answers);
/** "Analist çözüldü olarak işaretledi" */
export const answerLine = (r: Pick<Report, 'status'>) => t('saha.ans.line.' + r.status);
/** The pop-up line: "P-272 / 4. yer · Çözüldü" */
export const answerPop = (r: Pick<Report, 'plan' | 'seq' | 'status'>) => `${r.plan} / ${r.seq}. yer · ${t('saha.ans.st.' + r.status)}`;
/** The state of the last report on a row of "Kontrol ettiklerim"; nothing for a check with no problem. */
export function lastState(last: TaskLast | null | undefined): string {
  if (!last || last.kind === 'ok') return '';
  if (last.status === 'goruldu' || last.status === 'cozuldu') return t('saha.ans.row.' + last.status) + (last.status_at ? ' ' + at(last.status_at) : '');
  return t('saha.ans.row.yeni');
}

// a chip that says the same as a "Hayır" answer is not repeated
const SAME_AS: Record<string, (typeof ANSWERS)[number]> = { pano_yok: 'panel_near', engelli_park_yok: 'accessible_parking' };

/** The same rule as the server: "Yer boş ve ulaşılabilir" = Hayır is 'unsuitable'; any other Hayır, a chip or a note is a 'problem'. */
export function reportKind(a: Answers, issues: string[], note?: string | null): ReportKind {
  if (a.site_ok === false) return 'unsuitable';
  return ANSWERS.some(k => a[k] === false) || issues.length > 0 || !!(note || '').trim() ? 'problem' : 'ok';
}

const lowerFirst = (x: string) => (x ? x[0].toLocaleLowerCase('tr') + x.slice(1) : x);

/** The line the field worker sees before sending. The stored sentence is built by the server with the same rules;
 *  this one exists because the form also works offline. */
export function previewSentence(a: Answers, issues: string[], note: string | null | undefined, labels: Record<string, string>): string {
  const chips = issues.filter(k => !(SAME_AS[k] && a[SAME_AS[k]] === false)).map(k => (k === 'diger' ? t('fr.said.diger') : labels[k] ?? k));
  const answered = ANSWERS.slice(1).filter(k => a[k] === false).map(k => t('fr.no.' + k));
  const kind = reportKind(a, issues, note);
  if (kind === 'unsuitable')
    return [t('fr.unsuitable') + (chips.length ? ': ' + chips.map(lowerFirst).join(', ') : ''), ...answered].join('. ') + '. ' + t('fr.excluded');
  if (kind === 'ok') return t('fr.none');
  const parts = [...answered, ...chips];
  return (parts.length ? parts : [t('fr.noteOnly')]).join('. ') + '.';
}

export const noteStart = (note: string | null | undefined, n = 60) => {
  const s = (note || '').trim();
  return !s ? '' : '“' + (s.length > n ? s.slice(0, n).trimEnd() + '…' : s) + '”';
};
/** The two lines of the field worker's pop-up for a new request: where it is, and the start of the analyst's note ('' without one). */
export const requestPop = (r: Pick<Req, 'plan' | 'seq' | 'neighbourhood' | 'district_name' | 'note'>) => ({
  where: [`${r.plan} / ${r.seq}. yer`, r.neighbourhood?.replace(/ Mah\.?$/, ''), r.district_name].filter(Boolean).join(' · '),
  note: noteStart(r.note),
});

/** "P-193 / 2. yer (Ayrancı)": the head of the pop-up and of the preview line. */
export const siteName = (r: { plan: string; seq: number; neighbourhood?: string | null; district_name?: string | null }) =>
  `${r.plan} / ${r.seq}. yer` + (r.neighbourhood ? ` (${r.neighbourhood.replace(/ Mah\.?$/, '')})` : '') + (r.district_name ? ' · ' + r.district_name : '');

export type PinKind = 'new' | 'bad' | 'seen' | 'ok';
/** Pin on the Veri map: orange ! = new problem, red ✕ = site not suitable, grey = seen or solved, green = no problem. */
export function pinKind(r: Pick<Report, 'kind' | 'status'>): PinKind {
  if (r.kind === 'ok') return 'ok';
  if (r.status !== 'yeni') return 'seen';
  return r.kind === 'unsuitable' ? 'bad' : 'new';
}

/** The mark inside a pin: ✕ stays on an unsuitable site after it was seen. */
export const pinIcon = (r: Pick<Report, 'kind'>) => (r.kind === 'unsuitable' ? '✕' : r.kind === 'ok' ? '✓' : '!');

export const isUnseen = (r: Pick<Report, 'kind' | 'status'>) => r.kind !== 'ok' && r.status === 'yeni';
export const unseenCount = (list: Pick<Report, 'kind' | 'status'>[]) => list.filter(isUnseen).length;

// The bell reads the reports of every district (#131); the Veri map draws those of the district that is open.
export const inDistrict = <T extends Pick<Report, 'district_idx'>>(list: T[], district: number): T[] => list.filter(r => r.district_idx === district);
/** Unseen reports of the other districts, for the line under the layer row. */
export const unseenElsewhere = (list: Pick<Report, 'district_idx' | 'kind' | 'status'>[], district: number) =>
  list.filter(r => r.district_idx !== district && isUnseen(r)).length;

/** What the map shows: new problems always; seen ones and "sorun yok" returns only with their option. */
export function visibleReports<T extends Pick<Report, 'kind' | 'status'>>(list: T[], o: { seen: boolean; ok: boolean }): T[] {
  return list.filter(r => (r.kind === 'ok' ? o.ok : r.status === 'yeni' || o.seen));
}

/** One pin per site: a site checked more than once shows its newest report that is still unseen, else its newest one.
 *  The list comes newest first. */
export function onePerSite<T extends Pick<Report, 'plan_id' | 'seq' | 'kind' | 'status'>>(list: T[]): T[] {
  const best = new Map<string, T>();
  for (const r of list) { const k = r.plan_id + '/' + r.seq, b = best.get(k); if (!b || (!isUnseen(b) && isUnseen(r))) best.set(k, r); }
  return [...best.values()];
}

const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');

export type TaskTab = 'bekleyen' | 'benim' | 'tumu';
/** Open work: never checked, or asked again by the analyst after a check (#133); not while its check waits in the queue. */
export const isOpenTask = (x: Task) => !x.queued && (!x.checked || x.requested);
export const inTaskTab = (x: Task, tab: TaskTab) => (tab === 'bekleyen' ? isOpenTask(x) : tab === 'benim' ? x.mine || !!x.queued : true);
export const taskCounts = (list: Task[]): Record<TaskTab, number> =>
  ({ bekleyen: list.filter(x => inTaskTab(x, 'bekleyen')).length, benim: list.filter(x => inTaskTab(x, 'benim')).length, tumu: list.length });

export function searchTasks(list: Task[], q: string): Task[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter(x => { const hay = fold([x.plan, x.seq + '. yer', x.neighbourhood, x.cell].filter(Boolean).join(' ')); return words.every(w => hay.includes(w)); });
}

export const FOLD_FROM = 4;   // a plan with this many sites left becomes one row that opens
export type Sections = { requested: Task[]; single: Task[]; folded: { plan: string; plan_id: number; tasks: Task[] }[]; done: Task[] };

/** The list of image 1: what the analyst asked for first, then the other sites in the order of the server
 *  (most debated first), plans with many sites as one row, and what was already sent. */
export function taskSections(list: Task[]): Sections {
  const done = list.filter(x => !isOpenTask(x));
  const open = list.filter(isOpenTask);
  const requested = open.filter(x => x.requested);
  const rest = open.filter(x => !x.requested);
  const perPlan = new Map<number, Task[]>();
  for (const x of rest) perPlan.set(x.plan_id, [...(perPlan.get(x.plan_id) || []), x]);
  const single = rest.filter(x => perPlan.get(x.plan_id)!.length < FOLD_FROM);
  const folded = [...perPlan.values()].filter(v => v.length >= FOLD_FROM)
    .map(v => ({ plan: v[0].plan, plan_id: v[0].plan_id, tasks: [...v].sort((a, b) => a.seq - b.seq) }));
  return { requested, single, folded, done };
}

export const dirUrl = (lonlat: [number, number]) => `https://www.google.com/maps/dir/?api=1&destination=${lonlat[1]},${lonlat[0]}`;
const two = (n: number) => String(n).padStart(2, '0');
/** "30.12 14:05" in the clock of the device: the field worker and the analyst read the time of the visit. */
export function at(iso?: string | null): string {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(+d) ? `${two(d.getDate())}.${two(d.getMonth() + 1)} ${two(d.getHours())}:${two(d.getMinutes())}` : '';
}
export const day = (iso?: string | null) => at(iso).slice(0, 5);

/** The Veri layer "Saha bildirimleri": on = null follows the rule "on while there are unseen reports". */
export const useFieldLayer = create<{ on: boolean | null; seen: boolean; ok: boolean; focus: number | null; open: number | null;
  set: (p: Partial<{ on: boolean | null; seen: boolean; ok: boolean; focus: number | null; open: number | null }>) => void }>(set => ({
  on: null, seen: true, ok: false, focus: null, open: null, set: p => set(p) }));
