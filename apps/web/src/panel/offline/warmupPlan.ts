/**
 * Ce que précharge src/panel/offline/warmup.ts : semaines, périodes de l'emploi du temps et jours du cahier
 * de textes (fonctions pures, testées dans test/offline-warmup.test.ts).
 */
import { localIsoDate } from '../../edp/data';

/** Délai minimal entre deux préchargements. */
export const WARMUP_INTERVAL_MS = 30 * 60_000;
/** Jours du cahier de textes préchargés au plus. */
const MAX_HOMEWORK_DAYS = 24;

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** Lundi (00:00, heure locale) de la semaine de `date`, comme `startOfWeek(…, { weekStartsOn: 1 })`. */
export function mondayOf(date: Date): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return addDays(day, -((day.getDay() + 6) % 7));
}

/** Lundis des semaines préchargées : la précédente, la courante et les trois suivantes. */
export function warmupWeeks(today: Date): Date[] {
  const monday = mondayOf(today);
  return [-1, 0, 1, 2, 3].map((w) => addDays(monday, 7 * w));
}

/**
 * Périodes demandées par l'emploi du temps d'EDP (Timetable.jsx) : une semaine (vue semaine) ou deux
 * semaines consécutives (vue trois jours à cheval sur deux semaines), du lundi au dimanche.
 */
export function warmupCourseRanges(today: Date): [Date, Date][] {
  const weeks = warmupWeeks(today);
  const single = weeks.map((monday): [Date, Date] => [monday, addDays(monday, 6)]);
  const double = weeks.slice(1, -1).map((monday): [Date, Date] => [monday, addDays(monday, 13)]);
  return [...single, ...double];
}

/** Jours du cahier de textes : ceux qui ont des devoirs à venir, puis les jours de la semaine en cours. */
export function warmupHomeworkDays(today: Date, upcoming: string[]): string[] {
  const monday = mondayOf(today);
  const week = Array.from({ length: 6 }, (_, i) => localIsoDate(addDays(monday, i)));
  const days = [
    ...new Set([...upcoming.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort(), ...week]),
  ];
  return days.slice(0, MAX_HOMEWORK_DAYS);
}

/** Préchargement à refaire (horloge revenue en arrière : on ne se fie pas à la date enregistrée). */
export function warmupDue(last: number | null, now: number): boolean {
  return last === null || !Number.isFinite(last) || now < last || now - last >= WARMUP_INTERVAL_MS;
}
