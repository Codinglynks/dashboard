import type { FreeSlots, Section, TodayView, Travel, WeekView } from '@panel/shared';
import type { Bindings } from '../env';
import { getSettings } from '../db/settings';
import { getSyncState } from '../db/sync';
import { listTasks, toTask } from '../db/tasks';
import { getIdentity } from '../db/users';
import { effectiveFeatures, googleEnabled } from '../lib/google-config';
import { featuresOf, readGoogleData } from '../integrations/google/tokens';
import { HttpError } from '../lib/http';
import { mapGoogleError } from '../lib/google-errors';
import { addDays, localDateStr, mondayOf, startOfLocalDay } from '../lib/time';
import { getEvents, getFreeSlots, getTravel, toSlot } from './agenda';
import type { Background } from './courses';
import { getEdStatus, listGrades } from './ed';
import { isStale, readMailToReply, readUnreadMail, syncGmail } from './gmail-sync';

async function section<T>(fn: () => Promise<T>): Promise<Section<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    const mapped = mapGoogleError(err) ?? (err instanceof HttpError ? err : null);
    return { ok: false, error: mapped?.code ?? 'unavailable' };
  }
}

export async function buildToday(env: Bindings, userId: string): Promise<TodayView> {
  const settings = await getSettings(env.DB, userId);
  const tz = settings.timezone;
  const date = localDateStr(Date.now(), tz);
  const dayStart = startOfLocalDay(date, tz);
  const dayEnd = startOfLocalDay(addDays(date, 1), tz);

  const googleIdentity = await getIdentity(env.DB, userId, 'google');
  const gdata =
    googleIdentity && googleEnabled(env) ? await readGoogleData(env, googleIdentity) : null;
  const features = gdata
    ? effectiveFeatures(env, featuresOf(gdata))
    : { calendar: false, gmail: false, gmail_send: false, gmail_modify: false };
  const ed = await getEdStatus(env, userId);

  const notConnected = { ok: false, error: 'google_not_connected' } as const;
  const [events, mails] = await Promise.all([
    features.calendar
      ? section(() => getEvents(env, userId, dayStart, dayEnd))
      : Promise.resolve(notConnected),
    features.gmail
      ? section(async () => {
          const state = await getSyncState(env.DB, userId, 'gmail');
          if (isStale(state?.last_sync_at)) await syncGmail(env, userId);
          return {
            ...(await readUnreadMail(env.DB, userId, 8)),
            ...(await readMailToReply(env.DB, userId, 5)),
          };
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
    tasks: priority.map(toTask),
    mails,
    grades: ed.linked ? await listGrades(env, userId, 5) : [],
  };
}

/**
 * Créneaux libres du jour, ou de la semaine contenant `week`. Demandés à part du tableau de bord : un
 * emploi du temps lent ne retarde ni l'agenda, ni les tâches, ni les mails.
 */
export async function buildSlots(
  env: Bindings,
  userId: string,
  background: Background,
  week?: string,
): Promise<Section<FreeSlots>> {
  const { timezone: tz } = await getSettings(env.DB, userId);
  const start = week ? mondayOf(week) : localDateStr(Date.now(), tz);
  const to = startOfLocalDay(addDays(start, week ? 7 : 1), tz);
  const from = Math.max(startOfLocalDay(start, tz), Date.now());
  if (from >= to) return { ok: true, data: { slots: [], coursesIssue: null } };
  return section(async () => {
    const { slots, coursesIssue } = await getFreeSlots(env, userId, from, to, background);
    return { slots: slots.map(toSlot), coursesIssue };
  });
}

/** Trajets de la semaine contenant `week`, à part eux aussi : ils dépendent de l'emploi du temps. */
export async function buildTravel(
  env: Bindings,
  userId: string,
  background: Background,
  week: string,
): Promise<Section<Travel[]>> {
  const { timezone: tz } = await getSettings(env.DB, userId);
  const monday = mondayOf(week);
  const from = startOfLocalDay(monday, tz);
  const to = startOfLocalDay(addDays(monday, 7), tz);
  return section(() => getTravel(env, userId, from, to, background));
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
  const events = calendar
    ? await section(() => getEvents(env, userId, from, to))
    : ({ ok: false, error: 'google_not_connected' } as const);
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
    scheduledTasks: scheduled.map(toTask),
  };
}
