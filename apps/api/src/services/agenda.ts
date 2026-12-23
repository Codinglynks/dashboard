import type { CalendarEvent, CoursesIssue, Slot, Suggestion, Travel } from '@panel/shared';
import type { Bindings } from '../env';
import { getSettings, type UserSettings } from '../db/settings';
import { listSessionsBetween } from '../db/revision';
import { listTasks, type TaskRow } from '../db/tasks';
import { withGoogle } from '../integrations/google/api';
import { freeBusy, listAllEvents, listEvents } from '../integrations/google/calendar';
import { GoogleAccessError } from '../integrations/google/tokens';
import { guardGoogle, mapGoogleError } from '../lib/google-errors';
import { startOfLocalDay } from '../lib/time';
import { cancelledCourseOf } from './course-match';
import { findSchool, readBusyCourses, type Background, type BusyCourses } from './courses';
import { planTasks, type PlannableTask, type Unplanned } from './planner';
import { computeFreeSlots, mergeIntervals, subtractIntervals, type Interval } from './slots';
import { computeTravel, type Trip } from './travel';

export const MAX_RANGE_MS = 31 * 86400_000;

const NO_COURSES: BusyCourses = { busy: [], cancelled: [], issue: null };

const iso = (ms: number) => new Date(ms).toISOString();

export function toSlot(i: Interval): Slot {
  return { start: iso(i.start), end: iso(i.end) };
}

export const sessionInterval = (t: TaskRow): Interval => ({
  start: Date.parse(t.scheduled_start ?? ''),
  end: Date.parse(t.scheduled_end ?? ''),
});

/** Lecture de Google Agenda ; `null` s'il n'est pas connecté. */
export async function readCalendar<T>(
  env: Bindings,
  userId: string,
  read: (token: string) => Promise<T>,
): Promise<T | null> {
  try {
    return await withGoogle(env, userId, 'calendar', read);
  } catch (err) {
    if (
      err instanceof GoogleAccessError &&
      (err.code === 'not_linked' || err.code === 'scope_missing')
    )
      return null;
    throw mapGoogleError(err) ?? err;
  }
}

/**
 * Plages occupées de Google Calendar, sans les événements qui sont des cours annulés. Les titres, absents de
 * freeBusy, ne sont lus que si un cours annulé tombe sur une plage occupée.
 */
export async function googleBusy(
  token: string,
  range: { from: number; to: number },
  timeZone: string,
  courses: Promise<Pick<BusyCourses, 'cancelled'>>,
): Promise<Interval[]> {
  const [ranges, { cancelled }] = await Promise.all([
    freeBusy(token, { timeMin: iso(range.from), timeMax: iso(range.to), timeZone }),
    courses,
  ]);
  const busy = ranges.map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
  const window = { start: range.from, end: range.to };
  const overlaps = (a: Interval, b: Interval) => a.start < b.end && a.end > b.start;
  const suspects = cancelled.filter((c) => overlaps(c, window) && busy.some((b) => overlaps(b, c)));
  if (suspects.length === 0) return busy;

  const events = await listAllEvents(token, {
    timeMin: iso(Math.min(...suspects.map((c) => c.start))),
    timeMax: iso(Math.max(...suspects.map((c) => c.end))),
  });
  const freed = mergeIntervals(events.flatMap((e) => cancelledCourseOf(e, suspects) ?? []));
  if (freed.length === 0) return busy;
  // Un autre rendez-vous au même moment occupe toujours le créneau.
  const others = events
    .filter((e) => e.busy && !cancelledCourseOf(e, suspects))
    .map((e) =>
      e.allDay
        ? { start: startOfLocalDay(e.start, timeZone), end: startOfLocalDay(e.end, timeZone) }
        : { start: Date.parse(e.start), end: Date.parse(e.end) },
    );
  return [...busy.flatMap((b) => subtractIntervals(b, freed)), ...others].filter((b) =>
    overlaps(b, window),
  );
}

/**
 * Trajets de la période. Les événements de la veille et du lendemain sont lus aussi : un trajet peut commencer
 * ou finir hors de la période. Les cours ne sont demandés que si un événement a un lieu.
 */
async function readTravel(
  token: string,
  range: { from: number; to: number },
  settings: UserSettings,
  readCourses: () => Promise<Pick<BusyCourses, 'busy' | 'cancelled'>>,
): Promise<Trip[]> {
  if (settings.travelMinutes === 0) return [];
  const events = (
    await listAllEvents(token, {
      timeMin: iso(range.from - 86400_000),
      timeMax: iso(range.to + 86400_000),
    })
  ).filter((e) => e.busy && !e.allDay && e.location);
  if (events.length === 0) return [];
  const { busy, cancelled } = await readCourses();
  return computeTravel({
    events: events.filter((e) => !cancelledCourseOf(e, cancelled)),
    courses: busy,
    minutes: settings.travelMinutes,
    timezone: settings.timezone,
  }).filter((t) => t.start < range.to && t.end > range.from);
}

/** Trajets à afficher dans l'Agenda. */
export async function getTravel(
  env: Bindings,
  userId: string,
  from: number,
  to: number,
  background: Background,
): Promise<Travel[]> {
  const settings = await getSettings(env.DB, userId);
  if (settings.travelMinutes === 0) return [];
  const range = { from, to };
  const trips = await guardGoogle(() =>
    withGoogle(env, userId, 'calendar', (token) =>
      readTravel(token, range, settings, () =>
        coursesAround(env, userId, range, settings.timezone, background),
      ),
    ),
  );
  return trips.map((t) => ({ ...toSlot(t), from: t.from, to: t.to }));
}

/**
 * Plages libres de l'utilisateur sur [from, to] : règles personnelles, moins Google Calendar, les trajets et les
 * cours.
 * Google Calendar est facultatif avec un compte scolaire ; sans l'un ni l'autre, il est demandé.
 */
export async function getFreeSlots(
  env: Bindings,
  userId: string,
  from: number,
  to: number,
  background: Background,
): Promise<{ slots: Interval[]; coursesIssue: CoursesIssue | null }> {
  const [rules, school] = await Promise.all([getSettings(env.DB, userId), findSchool(env, userId)]);
  // Hors de ces plages (soir, jours exclus), l'emploi du temps ne change rien : il n'est pas lu.
  const candidates = computeFreeSlots({ from, to, busy: [], rules });
  const first = candidates[0];
  const last = candidates[candidates.length - 1];
  const reading: Promise<BusyCourses> =
    school && first && last
      ? readBusyCourses(env, userId, school, {
          from: first.start,
          to: last.end,
          timezone: rules.timezone,
          background,
        })
      : Promise.resolve(NO_COURSES);
  const [google, courses, sessions] = await Promise.all([
    withGoogle(env, userId, 'calendar', async (token) =>
      (
        await Promise.all([
          googleBusy(token, { from, to }, rules.timezone, reading),
          first ? readTravel(token, { from, to }, rules, () => reading) : [],
        ])
      ).flat(),
    ).catch((err: unknown) => {
      // Agenda pas connecté : facultatif avec un compte scolaire.
      if (
        school &&
        err instanceof GoogleAccessError &&
        (err.code === 'not_linked' || err.code === 'scope_missing')
      )
        return [];
      throw mapGoogleError(err) ?? err;
    }),
    reading,
    // Séances de révision, qui ne sont pas toutes dans Google Agenda.
    listSessionsBetween(env.DB, userId, from, to),
  ]);
  const busy = [...google, ...courses.busy, ...sessions.map(sessionInterval)];
  return { slots: computeFreeSlots({ from, to, busy, rules }), coursesIssue: courses.issue };
}

/** Cours autour d'un créneau. Emploi du temps indisponible : aucun, l'utilisateur en a été averti. */
export async function coursesAround(
  env: Bindings,
  userId: string,
  range: { from: number; to: number },
  timezone: string,
  background: Background,
): Promise<BusyCourses> {
  const school = await findSchool(env, userId);
  if (!school) return NO_COURSES;
  return readBusyCourses(env, userId, school, { ...range, timezone, background });
}

/** Événements de Google Agenda qui sont des cours annulés. Rien si l'emploi du temps manque ou date. */
export async function cancelledCourseEvents(
  env: Bindings,
  userId: string,
  range: { from: number; to: number },
  background: Background,
): Promise<CalendarEvent[]> {
  const { timezone } = await getSettings(env.DB, userId);
  const { cancelled, issue } = await coursesAround(env, userId, range, timezone, background);
  if (issue || cancelled.length === 0) return [];
  const events = await guardGoogle(() =>
    withGoogle(env, userId, 'calendar', (token) =>
      listAllEvents(token, { timeMin: iso(range.from), timeMax: iso(range.to) }),
    ),
  );
  return events.filter((e) => cancelledCourseOf(e, cancelled)).map(({ busy: _, ...e }) => e);
}

export async function getEvents(
  env: Bindings,
  userId: string,
  from: number,
  to: number,
): Promise<CalendarEvent[]> {
  return guardGoogle(() =>
    withGoogle(env, userId, 'calendar', (token) =>
      listEvents(token, { timeMin: iso(from), timeMax: iso(to) }),
    ),
  );
}

/** Propositions de créneaux pour les tâches ouvertes non planifiées, hors séances de révision. Aucune écriture. */
export async function suggestSchedule(
  env: Bindings,
  userId: string,
  days: number,
  background: Background,
): Promise<{
  suggestions: Suggestion[];
  unplanned: Unplanned[];
  coursesIssue: CoursesIssue | null;
}> {
  const now = Date.now();
  const to = now + days * 86400_000;
  const { slots, coursesIssue } = await getFreeSlots(env, userId, now, to, background);
  const rows = (await listTasks(env.DB, userId, { status: 'open' })).filter(
    (t) => !t.calendar_event_id && !t.plan_id,
  );
  const tasks: PlannableTask[] = rows.map((t) => ({
    id: t.id,
    title: t.title,
    priority: t.priority,
    dueAt: t.due_at ? Date.parse(t.due_at) : null,
    estimatedMinutes: t.estimated_minutes,
    createdAt: Date.parse(t.created_at),
  }));
  const { planned, unplanned } = planTasks(tasks, slots, { nowMs: now });
  return {
    suggestions: planned.map((p) => ({
      taskId: p.taskId,
      title: p.title,
      start: iso(p.start),
      end: iso(p.end),
    })),
    unplanned,
    coursesIssue,
  };
}
