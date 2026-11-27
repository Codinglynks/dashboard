import type { Section, TodayView, WeekView } from '@panel/shared';
import type { Bindings } from '../env';
import { getSettings } from '../db/settings';
import { getSyncState } from '../db/sync';
import { listTasks, toTask } from '../db/tasks';
import { getIdentity } from '../db/users';
import { googleEnabled } from '../lib/google-config';
import { featuresOf, readGoogleData } from '../integrations/google/tokens';
import { HttpError } from '../lib/http';
import { mapGoogleError } from '../lib/google-errors';
import { addDays, localDateStr, startOfLocalDay, weekdayOf } from '../lib/time';
import { getEvents, getFreeSlots, toSlot } from './agenda';
import { getEdStatus, listGrades } from './ed';
import { readCachedMail, syncGmail } from './gmail-sync';

async function section<T>(fn: () => Promise<T>): Promise<Section<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    const mapped = mapGoogleError(err) ?? (err instanceof HttpError ? err : null);
    return { ok: false, error: mapped?.code ?? 'unavailable' };
  }
}

const STALE_MS = 5 * 60_000;

export async function buildToday(env: Bindings, userId: string): Promise<TodayView> {
  const settings = await getSettings(env.DB, userId);
  const tz = settings.timezone;
  const date = localDateStr(Date.now(), tz);
  const dayStart = startOfLocalDay(date, tz);
  const dayEnd = startOfLocalDay(addDays(date, 1), tz);

  const googleIdentity = await getIdentity(env.DB, userId, 'google');
  const gdata =
    googleIdentity && googleEnabled(env) ? await readGoogleData(env, googleIdentity) : null;
  const features = gdata ? featuresOf(gdata) : { calendar: false, gmail: false, gmail_send: false };
  const ed = await getEdStatus(env, userId);

  const notConnected = { ok: false, error: 'google_not_connected' } as const;
  const [events, freeSlots, mails] = await Promise.all([
    features.calendar
      ? section(() => getEvents(env, userId, dayStart, dayEnd))
      : Promise.resolve(notConnected),
    features.calendar
      ? section(async () => {
          const { slots } = await getFreeSlots(
            env,
            userId,
            Math.max(dayStart, Date.now()),
            dayEnd,
            settings,
          );
          return slots.map(toSlot);
        })
      : Promise.resolve(notConnected),
    features.gmail
      ? section(async () => {
          const state = await getSyncState(env.DB, userId, 'gmail');
          const stale =
            !state?.last_sync_at || Date.now() - Date.parse(state.last_sync_at) > STALE_MS;
          if (stale) await syncGmail(env, userId);
          const cached = await readCachedMail(env.DB, userId, { unreadOnly: true, limit: 8 });
          return { messages: cached.messages, unreadTotal: cached.unreadTotal };
        })
      : Promise.resolve(notConnected),
  ]);

  const open = await listTasks(env.DB, userId, { status: 'open' });
  const horizon = dayEnd + 2 * 86400_000;
  const priority = open
    .filter((t) => t.source !== 'ecoledirecte')
    .filter(
      (t) =>
        t.priority === 'urgent' ||
        t.priority === 'high' ||
        (t.due_at !== null && Date.parse(t.due_at) < horizon),
    )
    .slice(0, 8);
  const homework = open
    .filter((t) => t.source === 'ecoledirecte')
    .sort((a, b) => (a.due_at ?? '9').localeCompare(b.due_at ?? '9'))
    .slice(0, 8);

  return {
    date,
    timezone: tz,
    integrations: {
      calendar: features.calendar,
      gmail: features.gmail,
      googleNeedsReauth: gdata?.needsReauth === true,
      ecoledirecte: ed.linked,
      ecoledirecteNeedsReauth: ed.needsReauth,
    },
    events,
    freeSlots,
    tasks: priority.map(toTask),
    homework: homework.map(toTask),
    mails,
    grades: ed.linked ? await listGrades(env.DB, userId, 5) : [],
  };
}

/** Lundi (YYYY-MM-DD) de la semaine locale contenant `date`. */
export function mondayOf(date: string): string {
  const wd = weekdayOf(date); // 0 = dimanche
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}

export async function buildWeek(
  env: Bindings,
  userId: string,
  startDate?: string,
): Promise<WeekView> {
  const settings = await getSettings(env.DB, userId);
  const tz = settings.timezone;
  const monday = mondayOf(startDate ?? localDateStr(Date.now(), tz));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const from = startOfLocalDay(monday, tz);
  const to = startOfLocalDay(addDays(monday, 7), tz);

  const googleIdentity = await getIdentity(env.DB, userId, 'google');
  const gdata =
    googleIdentity && googleEnabled(env) ? await readGoogleData(env, googleIdentity) : null;
  const calendar = gdata ? featuresOf(gdata).calendar : false;
  const notConnected = { ok: false, error: 'google_not_connected' } as const;

  const [events, freeSlots] = await Promise.all([
    calendar ? section(() => getEvents(env, userId, from, to)) : Promise.resolve(notConnected),
    calendar
      ? section(async () => {
          const { slots } = await getFreeSlots(
            env,
            userId,
            Math.max(from, Date.now()),
            to,
            settings,
          );
          return slots.map(toSlot);
        })
      : Promise.resolve(notConnected),
  ]);
  const scheduled = (await listTasks(env.DB, userId, { status: 'open' })).filter(
    (t) =>
      t.scheduled_start &&
      Date.parse(t.scheduled_start) >= from &&
      Date.parse(t.scheduled_start) < to,
  );
  return {
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    timezone: tz,
    days,
    events,
    freeSlots,
    scheduledTasks: scheduled.map(toTask),
  };
}
