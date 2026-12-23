import type { CalendarEvent, Slot, Suggestion } from '@panel/shared';
import type { Bindings } from '../env';
import { getSettings, type UserSettings } from '../db/settings';
import { listSessionsBetween } from '../db/revision';
import { listTasks, type TaskRow } from '../db/tasks';
import { withGoogle } from '../integrations/google/api';
import { freeBusy, listEvents } from '../integrations/google/calendar';
import { GoogleAccessError } from '../integrations/google/tokens';
import type { Background } from '../lib/background';
import { guardGoogle, mapGoogleError } from '../lib/google-errors';
import { HttpError } from '../lib/http';
import { type CourseHours, readSchoolHours } from './courses';
import { planTasks, type PlannableTask, type Unplanned } from './planner';
import { computeFreeSlots, type Interval } from './slots';

export const MAX_RANGE_MS = 31 * 86400_000;

const iso = (ms: number) => new Date(ms).toISOString();

export function toSlot(i: Interval): Slot {
  return { start: iso(i.start), end: iso(i.end) };
}

const toInterval = (s: Slot): Interval => ({ start: Date.parse(s.start), end: Date.parse(s.end) });

export const sessionInterval = (t: TaskRow): Interval =>
  toInterval({ start: t.scheduled_start ?? '', end: t.scheduled_end ?? '' });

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

export interface FreeSlots {
  slots: Interval[];
  settings: UserSettings;
  /** Date (ISO) de la copie de l'emploi du temps utilisée si l'établissement n'a pas répondu. */
  timetableAt: string | null;
}

/**
 * Plages libres de l'utilisateur sur [from, to] : règles personnelles, moins les cours et Google Agenda. Un seul
 * des deux suffit ; une source reliée mais illisible est une erreur, un créneau pourrait tomber sur un cours.
 */
export async function getFreeSlots(
  env: Bindings,
  userId: string,
  from: number,
  to: number,
  background: Background,
  settings?: UserSettings,
): Promise<FreeSlots> {
  const rules = settings ?? (await getSettings(env.DB, userId));
  const [busy, school, sessions] = await Promise.all([
    readCalendar(env, userId, (token) =>
      freeBusy(token, { timeMin: iso(from), timeMax: iso(to), timeZone: rules.timezone }),
    ),
    readSchoolHours(env, userId, from, to, rules.timezone, background),
    listSessionsBetween(env.DB, userId, from, to),
  ]);
  if (!busy && !school) {
    throw new HttpError(
      409,
      'google_not_connected',
      'Reliez votre compte scolaire ou Google Calendar dans les paramètres.',
    );
  }
  const slots = computeFreeSlots({
    from,
    to,
    busy: [
      ...(busy ?? []).map(toInterval),
      ...(school?.courses ?? []),
      // Séances de révision, qui ne sont pas toutes dans Google Agenda.
      ...sessions.map(sessionInterval),
    ],
    rules,
  });
  return {
    slots,
    settings: rules,
    timetableAt: school?.copyAt ? iso(school.copyAt) : null,
  };
}

/** Premier cours qui chevauche [start, end], s'il y en a un. */
export async function findCourse(
  env: Bindings,
  userId: string,
  start: number,
  end: number,
  tz: string,
  background: Background,
): Promise<CourseHours | null> {
  const school = await readSchoolHours(env, userId, start, end, tz, background);
  return school?.courses[0] ?? null;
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
): Promise<{ suggestions: Suggestion[]; unplanned: Unplanned[]; timetableAt: string | null }> {
  const now = Date.now();
  const to = now + days * 86400_000;
  const { slots, timetableAt } = await getFreeSlots(env, userId, now, to, background);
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
    timetableAt,
  };
}
