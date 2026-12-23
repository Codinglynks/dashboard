import type { CalendarEvent, CoursesIssue, Slot, Suggestion } from '@panel/shared';
import type { Bindings } from '../env';
import { getSettings } from '../db/settings';
import { listTasks } from '../db/tasks';
import { withGoogle } from '../integrations/google/api';
import { freeBusy, listEvents } from '../integrations/google/calendar';
import { GoogleAccessError } from '../integrations/google/tokens';
import { guardGoogle, mapGoogleError } from '../lib/google-errors';
import { findSchool, readBusyCourses, type Background } from './courses';
import { planTasks, type PlannableTask, type Unplanned } from './planner';
import { computeFreeSlots, type Interval } from './slots';

export const MAX_RANGE_MS = 31 * 86400_000;

const iso = (ms: number) => new Date(ms).toISOString();

export function toSlot(i: Interval): Slot {
  return { start: iso(i.start), end: iso(i.end) };
}

/** Plages occupées de Google Calendar ; l'erreur d'accès si l'agenda n'est pas connecté. */
async function googleBusy(
  env: Bindings,
  userId: string,
  range: { from: number; to: number },
  timeZone: string,
): Promise<Interval[] | GoogleAccessError> {
  try {
    const busy = await withGoogle(env, userId, 'calendar', (token) =>
      freeBusy(token, { timeMin: iso(range.from), timeMax: iso(range.to), timeZone }),
    );
    return busy.map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
  } catch (err) {
    if (
      err instanceof GoogleAccessError &&
      (err.code === 'not_linked' || err.code === 'scope_missing')
    )
      return err;
    throw mapGoogleError(err) ?? err;
  }
}

/**
 * Plages libres de l'utilisateur sur [from, to] : règles personnelles, moins Google Calendar et les cours.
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
  const [google, courses] = await Promise.all([
    googleBusy(env, userId, { from, to }, rules.timezone),
    school && first && last
      ? readBusyCourses(env, userId, school, {
          from: first.start,
          to: last.end,
          timezone: rules.timezone,
          background,
        })
      : { busy: [], issue: null },
  ]);
  if (google instanceof GoogleAccessError && !school) throw mapGoogleError(google) ?? google;
  const busy = google instanceof GoogleAccessError ? courses.busy : [...google, ...courses.busy];
  return { slots: computeFreeSlots({ from, to, busy, rules }), coursesIssue: courses.issue };
}

/** Un cours occupe-t-il ce créneau ? Emploi du temps indisponible : non, l'utilisateur en a été averti. */
export async function hasCourseDuring(
  env: Bindings,
  userId: string,
  from: number,
  to: number,
  timezone: string,
  background: Background,
): Promise<boolean> {
  const school = await findSchool(env, userId);
  if (!school) return false;
  const { busy } = await readBusyCourses(env, userId, school, { from, to, timezone, background });
  return busy.some((c) => c.start < to && c.end > from);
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

/** Propositions de créneaux pour les tâches ouvertes non planifiées. Aucune écriture. */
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
    (t) => !t.calendar_event_id,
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
