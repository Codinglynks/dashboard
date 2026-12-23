import { parseEdDateTime } from '@panel/shared';
import { namesSubject, type CancelledCourse } from './course-match';
import { addDays, localDateStr, minutesOfTime, weekdayOf, zonedToUtcMs } from '../lib/time';

export interface Interval {
  /** ms epoch UTC */
  start: number;
  end: number;
}

export interface SlotRules {
  timezone: string;
  /** HH:MM dans le fuseau de l'utilisateur */
  dayStart: string;
  dayEnd: string;
  breaks: { start: string; end: string }[];
  /** Déjeuner personnel : une pause de plus quand il est activé (absent = désactivé). */
  lunchEnabled?: boolean;
  lunchStart?: string;
  lunchEnd?: string;
  /** 0 = dimanche … 6 = samedi */
  excludedDays: number[];
  minSlotMinutes: number;
}

/** Cours de l'emploi du temps au format École Directe (Pronote est converti dans ce format). */
export type RawCourse = Record<string, unknown>;

/** Permanence et congés : inscrits à l'emploi du temps, mais l'élève n'a pas cours. */
const FREE_TYPES = new Set(['PERMANENCE', 'CONGE']);
const FREE_LABEL = /^(perm|permanences?|conges?)\b/i;

/** Même lecture des indicateurs que l'emploi du temps d'EDP (`apiBoolean`). */
const isTrue = (v: unknown) => v === true || v === 1 || v === '1' || v === 'true';

const subjectOf = (c: RawCourse) => String(c.matiere || c.text || '').trim();

function courseInterval(c: RawCourse, timezone: string): Interval | null {
  const start = parseEdDateTime(String(c.start_date ?? ''), timezone);
  const end = parseEdDateTime(String(c.end_date ?? ''), timezone);
  return start && end ? { start: Date.parse(start), end: Date.parse(end) } : null;
}

/** Cours annulés, sauf ceux maintenus autrement : même matière, au même moment (professeur ou salle changés). */
export function cancelledCourses(courses: RawCourse[], timezone: string): CancelledCourse[] {
  const read = (list: RawCourse[]) =>
    list.flatMap((c) => {
      const interval = courseInterval(c, timezone);
      return interval && subjectOf(c) ? [{ ...interval, subject: subjectOf(c) }] : [];
    });
  const kept = read(courses.filter((c) => !isTrue(c.isAnnule)));
  return read(courses.filter((c) => isTrue(c.isAnnule))).filter(
    (c) =>
      !kept.some((k) => k.start < c.end && k.end > c.start && namesSubject(k.subject, c.subject)),
  );
}

/** Heures où l'élève a réellement cours : sans les cours annulés, la permanence ni les congés. */
export function busyCourses(
  courses: RawCourse[],
  timezone: string,
): (Interval & { subject: string })[] {
  return courses.flatMap((c) => {
    if (isTrue(c.isAnnule)) return [];
    const label = subjectOf(c).normalize('NFD').replace(/\p{M}/gu, '');
    if (FREE_TYPES.has(String(c.typeCours ?? '').toUpperCase()) || FREE_LABEL.test(label))
      return [];
    const interval = courseInterval(c, timezone);
    return interval ? [{ ...interval, subject: subjectOf(c) }] : [];
  });
}

/** Fusionne des intervalles triés/chevauchants. */
export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list
    .filter((i) => i.end > i.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Interval[] = [];
  for (const cur of sorted) {
    const last = out[out.length - 1];
    if (last && cur.start <= last.end) last.end = Math.max(last.end, cur.end);
    else out.push({ ...cur });
  }
  return out;
}

/** Soustrait des intervalles bloqués (déjà fusionnés) d'une fenêtre. */
export function subtractIntervals(window: Interval, blocked: Interval[]): Interval[] {
  const result: Interval[] = [];
  let cursor = window.start;
  for (const b of blocked) {
    if (b.end <= cursor) continue;
    if (b.start >= window.end) break;
    if (b.start > cursor) result.push({ start: cursor, end: Math.min(b.start, window.end) });
    cursor = Math.max(cursor, b.end);
    if (cursor >= window.end) break;
  }
  if (cursor < window.end) result.push({ start: cursor, end: window.end });
  return result;
}

/**
 * Calcule les plages libres entre `from` et `to` :
 *  - uniquement dans la journée de travail de l'utilisateur (début/fin, fuseau configurable) ;
 *  - hors jours exclus, hors pauses, hors plages occupées (Google Calendar et cours) ;
 *  - en ne gardant que les créneaux d'au moins `minSlotMinutes`.
 * Fonction pure : aucune I/O, testable sans Google.
 */
export function computeFreeSlots(p: {
  from: number;
  to: number;
  busy: Interval[];
  rules: SlotRules;
}): Interval[] {
  const { from, to, rules } = p;
  if (to <= from) return [];
  const busy = mergeIntervals(p.busy);
  const minMs = rules.minSlotMinutes * 60_000;
  const slots: Interval[] = [];

  const lastDate = localDateStr(to - 1, rules.timezone);
  // Un jour de marge avant : `from` peut précéder minuit local de quelques heures.
  let date = localDateStr(from, rules.timezone);
  for (let guard = 0; guard < 400 && date <= lastDate; guard++, date = addDays(date, 1)) {
    if (rules.excludedDays.includes(weekdayOf(date))) continue;
    const winStart = Math.max(zonedToUtcMs(date, rules.dayStart, rules.timezone), from);
    const winEnd = Math.min(zonedToUtcMs(date, rules.dayEnd, rules.timezone), to);
    if (winEnd <= winStart) continue;

    const allBreaks =
      rules.lunchEnabled && rules.lunchStart && rules.lunchEnd
        ? [...rules.breaks, { start: rules.lunchStart, end: rules.lunchEnd }]
        : rules.breaks;
    const breaks: Interval[] = allBreaks
      .filter((b) => minutesOfTime(b.end) > minutesOfTime(b.start))
      .map((b) => ({
        start: zonedToUtcMs(date, b.start, rules.timezone),
        end: zonedToUtcMs(date, b.end, rules.timezone),
      }));
    const blocked = mergeIntervals([...busy, ...breaks]);
    for (const free of subtractIntervals({ start: winStart, end: winEnd }, blocked)) {
      if (free.end - free.start >= minMs) slots.push(free);
    }
  }
  return slots;
}
