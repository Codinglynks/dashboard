import {
  REVISION_MINUTES,
  REVISION_WINDOW_DAYS,
  type BusyTime,
  type RevisionAvailability,
} from './revision';
import type { Slot } from './tasks';
import { addDays, localDateStr, zonedToUtcMs } from './time';

/**
 * Répartition des séances de révision avant un contrôle. Fonctions pures, sans réseau ni IA : la fenêtre
 * « Réviser » s'en sert à chaque réglage, le serveur pour revérifier les heures validées.
 */

const MINUTE = 60_000;
/** Pause après le dernier cours de la journée, et entre deux séances le même jour. */
const AFTER_COURSES = 30 * MINUTE;
const BETWEEN_SESSIONS = 15 * MINUTE;
/** Une séance proposée ne commence pas avant ce délai : le temps de lire et de valider. */
const LEAD = 15 * MINUTE;
/** Première heure proposée un jour sans cours. */
const FREE_DAY_START = '10:00';
/** Durées essayées quand les séances demandées ne tiennent pas. */
const SHORTER_MINUTES = [120, 90, 60, 45, 30, 20, 15];

interface Range {
  start: number;
  end: number;
}

/** Jours entre deux dates AAAA-MM-JJ. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400_000);
}

/** Nombre de séances proposé d'office : trois, moins si le contrôle est trop proche. */
export function defaultSessionCount(daysLeft: number): number {
  return Math.max(0, Math.min(3, daysLeft));
}

/**
 * Jours visés, en nombre de jours avant le contrôle, du plus éloigné au plus proche : J-7, J-3 et J-1, resserrés
 * si le contrôle est proche. Une séance de plus coupe l'intervalle le plus long depuis J-14 ; quand chaque jour
 * a la sienne, les suivantes doublent les premiers jours.
 */
export function revisionTargets(daysLeft: number, count: number): number[] {
  if (daysLeft < 1 || count < 1) return [];
  const first = Math.min(daysLeft, REVISION_WINDOW_DAYS);
  const base =
    daysLeft >= 7
      ? [7, 3, 1]
      : daysLeft >= 4
        ? [daysLeft, Math.floor((daysLeft + 1) / 2), 1]
        : [3, 2, 1].filter((d) => d <= daysLeft);
  const days = base.slice(-count);
  while (days.length < Math.min(count, first)) {
    let best = { length: first - days[0]!, day: first };
    for (let i = 1; i < days.length; i++) {
      const [before, after] = [days[i - 1]!, days[i]!];
      // À égalité, l'intervalle le plus proche du contrôle.
      if (before - after >= Math.max(2, best.length)) {
        best = { length: before - after, day: Math.floor((before + after) / 2) };
      }
    }
    days.push(best.day);
    days.sort((a, b) => b - a);
  }
  const single = days.length;
  for (let i = 0; days.length < count; i++) days.push(days[i % single]!);
  return days.sort((a, b) => b - a);
}

const roundUp = (ms: number, step: number) => Math.ceil(ms / step) * step;

/** Premier début possible à partir de `from`, au quart d'heure si la séance y tient. */
function firstFit(free: Range[], from: number, length: number): number | null {
  for (const slot of free) {
    for (const step of [15 * MINUTE, 5 * MINUTE, MINUTE]) {
      const start = roundUp(Math.max(slot.start, from), step);
      if (start + length <= slot.end) return start;
    }
  }
  return null;
}

/** Retire les séances déjà placées, pause comprise. */
function without(free: Range[], placed: Range[]): Range[] {
  return placed.reduce<Range[]>(
    (slots, p) =>
      slots.flatMap((s) => {
        const [start, end] = [p.start - BETWEEN_SESSIONS, p.end + BETWEEN_SESSIONS];
        if (end <= s.start || start >= s.end) return [s];
        return [
          { start: s.start, end: start },
          { start: end, end: s.end },
        ].filter((r) => r.end > r.start);
      }),
    free,
  );
}

interface Day {
  free: Range[];
  /** Fin du dernier cours, sinon l'heure de début d'un jour libre. */
  preferred: number[];
}

function groupByDay(availability: RevisionAvailability): Map<string, Day> {
  const { timezone: tz, slots, busy } = availability;
  const days = new Map<string, Day>();
  for (const s of slots) {
    const date = localDateStr(Date.parse(s.start), tz);
    const day = days.get(date) ?? {
      free: [],
      preferred: [zonedToUtcMs(date, FREE_DAY_START, tz)],
    };
    day.free.push({ start: Date.parse(s.start), end: Date.parse(s.end) });
    days.set(date, day);
  }
  const lastCourse = new Map<string, number>();
  for (const b of busy) {
    if (b.kind !== 'course') continue;
    const end = Date.parse(b.end);
    const date = localDateStr(Date.parse(b.start), tz);
    lastCourse.set(date, Math.max(end, lastCourse.get(date) ?? 0));
  }
  for (const [date, end] of lastCourse) {
    const day = days.get(date);
    if (day) day.preferred = [end + AFTER_COURSES, end];
  }
  return days;
}

export interface RevisionProposal {
  /** Séances ajoutées à celles de `kept`. */
  sessions: Slot[];
  /** Séances voulues, celles de `kept` comprises : `sessions` en compte moins si la place manque. */
  wanted: number;
  /** Séances plus courtes qui tiendraient mieux, quand la place manque. */
  alternative: { count: number; minutes: number } | null;
}

export interface RevisionRequest {
  examDate: string;
  availability: RevisionAvailability;
  now: number;
  /** Séances voulues au total, celles de `kept` comprises. */
  count?: number;
  minutes?: number;
  /** Séances déjà faites ou choisies : elles ne bougent pas et comptent pour le jour visé le plus proche. */
  kept?: Slot[];
}

function place(p: RevisionRequest, days: Map<string, Day>, count: number, minutes: number): Slot[] {
  const { examDate, now } = p;
  const today = localDateStr(now, p.availability.timezone);
  const daysLeft = daysBetween(today, examDate);
  const last = Math.min(daysLeft, REVISION_WINDOW_DAYS);
  const length = minutes * MINUTE;
  const placed = new Map<number, Range[]>();
  const added: Range[] = [];
  const targets = revisionTargets(daysLeft, count);
  for (const s of p.kept ?? []) {
    const start = Date.parse(s.start);
    const daysBefore = daysBetween(localDateStr(start, p.availability.timezone), examDate);
    placed.set(daysBefore, [...(placed.get(daysBefore) ?? []), { start, end: Date.parse(s.end) }]);
    const distance = (d: number) => Math.abs(d - daysBefore);
    const nearest = targets.reduce((a, b) => (distance(b) < distance(a) ? b : a), Infinity);
    if (targets.includes(nearest)) targets.splice(targets.indexOf(nearest), 1);
  }

  const tryDay = (daysBefore: number): boolean => {
    const day = days.get(addDays(examDate, -daysBefore));
    if (!day) return false;
    const already = placed.get(daysBefore) ?? [];
    const free = without(day.free, already);
    for (const from of [...day.preferred, 0]) {
      const start = firstFit(free, Math.max(from, now + LEAD), length);
      if (start === null) continue;
      const session = { start, end: start + length };
      placed.set(daysBefore, [...already, session]);
      added.push(session);
      return true;
    }
    return false;
  };
  const sessionsOn = (d: number) => placed.get(d)?.length ?? 0;

  // Les jours visés d'abord, puis pour ceux qui n'ont pas de place le jour libre le plus proche, d'abord plus tôt.
  const displaced: number[] = [];
  for (const target of targets) {
    if (sessionsOn(target) > 0 || !tryDay(target)) displaced.push(target);
  }
  for (const target of displaced) {
    const candidates = Array.from({ length: last }, (_, i) => i + 1).sort(
      (a, b) =>
        sessionsOn(a) - sessionsOn(b) || Math.abs(a - target) - Math.abs(b - target) || b - a,
    );
    candidates.some(tryDay);
  }
  return added
    .sort((a, b) => a.start - b.start)
    .map((r) => ({ start: new Date(r.start).toISOString(), end: new Date(r.end).toISOString() }));
}

/** Séances proposées avant le contrôle, jamais le jour même ni en dehors des créneaux libres. */
export function proposeRevision(p: RevisionRequest): RevisionProposal {
  const daysLeft = daysBetween(localDateStr(p.now, p.availability.timezone), p.examDate);
  const minutes = p.minutes ?? REVISION_MINUTES.default;
  const wanted = daysLeft < 1 ? 0 : (p.count ?? defaultSessionCount(daysLeft));
  const kept = p.kept?.length ?? 0;
  const days = groupByDay(p.availability);
  const sessions = place(p, days, wanted, minutes);
  let alternative: RevisionProposal['alternative'] = null;
  if (kept + sessions.length < wanted) {
    let best = kept + sessions.length;
    for (const shorter of SHORTER_MINUTES) {
      if (shorter >= minutes || best === wanted) continue;
      const count = kept + place(p, days, wanted, shorter).length;
      if (count > best) {
        best = count;
        alternative = { count, minutes: shorter };
      }
    }
  }
  return { sessions, wanted, alternative };
}

/** Motif de refus d'une séance, ou `null` si elle convient. */
export function revisionSessionProblem(
  session: Slot,
  p: { examDate: string; timezone: string; busy: BusyTime[]; others: Slot[]; now: number },
): string | null {
  const start = Date.parse(session.start);
  const end = Date.parse(session.end);
  if (Number.isNaN(start) || Number.isNaN(end)) return 'Choisissez un jour et une heure.';
  if (start < p.now) return 'Cette heure est déjà passée.';
  const day = localDateStr(start, p.timezone);
  if (day >= p.examDate) return 'Choisissez un jour avant le contrôle.';
  if (localDateStr(end - 1, p.timezone) !== day) return 'La séance doit finir avant minuit.';
  const overlaps = (s: Slot) => Date.parse(s.start) < end && Date.parse(s.end) > start;
  if (p.others.some(overlaps)) return 'Une autre séance du plan est à cette heure.';
  const busy = p.busy.find(overlaps);
  if (!busy) return null;
  return busy.kind === 'course'
    ? `Vous avez cours à cette heure : ${busy.label}.`
    : `Déjà pris dans votre agenda : ${busy.label}.`;
}
