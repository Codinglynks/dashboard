import type { CalendarEvent, Slot, Suggestion } from '@panel/shared';
import type { Bindings } from '../env';
import { getSettings, type UserSettings } from '../db/settings';
import { listTasks } from '../db/tasks';
import { withGoogle } from '../integrations/google/api';
import { freeBusy, listEvents } from '../integrations/google/calendar';
import { guardGoogle } from '../lib/google-errors';
import { planTasks, type PlannableTask, type Unplanned } from './planner';
import { computeFreeSlots, type Interval } from './slots';

export const MAX_RANGE_MS = 31 * 86400_000;

const iso = (ms: number) => new Date(ms).toISOString();

export function toSlot(i: Interval): Slot {
  return { start: iso(i.start), end: iso(i.end) };
}

/** Plages libres de l'utilisateur sur [from, to] (freeBusy + règles personnelles). */
export async function getFreeSlots(
  env: Bindings,
  userId: string,
  from: number,
  to: number,
  settings?: UserSettings,
): Promise<{ slots: Interval[]; settings: UserSettings }> {
  const rules = settings ?? (await getSettings(env.DB, userId));
  const busy = await guardGoogle(() =>
    withGoogle(env, userId, 'calendar', (token) =>
      freeBusy(token, { timeMin: iso(from), timeMax: iso(to), timeZone: rules.timezone }),
    ),
  );
  const slots = computeFreeSlots({
    from,
    to,
    busy: busy.map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) })),
    rules,
  });
  return { slots, settings: rules };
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
): Promise<{ suggestions: Suggestion[]; unplanned: Unplanned[] }> {
  const now = Date.now();
  const to = now + days * 86400_000;
  const { slots } = await getFreeSlots(env, userId, now, to);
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
  };
}
