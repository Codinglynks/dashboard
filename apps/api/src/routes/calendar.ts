import { Hono } from 'hono';
import {
  cancelledCoursesSchema,
  rescheduleSchema,
  scheduleSchema,
  settingsSchema,
  suggestQuerySchema,
  type FreeSlots,
} from '@panel/shared';
import { getSettings, saveSettings } from '../db/settings';
import { getTask, getTaskByEvent, moveTaskSchedule, setTaskSchedule, toTask } from '../db/tasks';
import { withGoogle } from '../integrations/google/api';
import { createEvent, deleteEvent, moveEvent } from '../integrations/google/calendar';
import { badRequest, conflict, inBackground, notFound, parseJson, validate } from '../lib/http';
import { guardGoogle } from '../lib/google-errors';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { isValidTimeZone } from '../lib/time';
import {
  cancelledCourseEvents,
  coursesAround,
  getEvents,
  getFreeSlots,
  googleBusy,
  MAX_RANGE_MS,
  suggestSchedule,
  toSlot,
} from '../services/agenda';
import type { AppEnv } from '../types';

export const calendarRoutes = new Hono<AppEnv>();
calendarRoutes.use('*', requireAuth);

/** Une séance de révision a toujours une heure : elle se déplace et se supprime avec son plan (routes/revision.ts). */
const revisionSession = () =>
  conflict('Cette séance fait partie d’un plan de révision.', 'revision_session');

/** Lit ?from=&to= (ISO). Défaut : maintenant → +7 jours. Plage limitée à 31 jours. */
export function parseRange(
  from: string | undefined,
  to: string | undefined,
): { from: number; to: number } {
  const f = from ? Date.parse(from) : Date.now();
  const t = to ? Date.parse(to) : f + 7 * 86400_000;
  if (!Number.isFinite(f) || !Number.isFinite(t)) throw badRequest('Dates invalides');
  if (t <= f) throw badRequest('La fin doit suivre le début');
  if (t - f > MAX_RANGE_MS) throw badRequest('Plage trop grande (31 jours maximum)');
  return { from: f, to: t };
}

calendarRoutes.get('/events', async (c) => {
  const { from, to } = parseRange(c.req.query('from'), c.req.query('to'));
  return c.json({ events: await getEvents(c.env, auth(c).userId, from, to) });
});

calendarRoutes.get('/free-slots', async (c) => {
  const { from, to } = parseRange(c.req.query('from'), c.req.query('to'));
  const { slots, coursesIssue } = await getFreeSlots(c.env, auth(c).userId, from, to, (p) =>
    inBackground(c, p),
  );
  return c.json({ slots: slots.map(toSlot), coursesIssue } satisfies FreeSlots);
});

calendarRoutes.get('/suggestions', async (c) => {
  const { days } = validate(suggestQuerySchema, { days: c.req.query('days') });
  return c.json(await suggestSchedule(c.env, auth(c).userId, days, (p) => inBackground(c, p)));
});

/** Crée l'événement Google Calendar : uniquement sur action explicite de l'utilisateur. */
calendarRoutes.post('/schedule', async (c) => {
  const a = auth(c);
  const input = await parseJson(c, scheduleSchema);
  const start = Date.parse(input.start);
  const end = Date.parse(input.end);
  if (end <= start) throw badRequest('La fin doit suivre le début');
  if (end - start > 12 * 3600_000) throw badRequest('Un créneau ne peut pas dépasser 12 heures');
  if (start < Date.now() - 5 * 60_000) throw badRequest('Ce créneau est dans le passé');

  const task = await getTask(c.env.DB, a.userId, input.taskId);
  if (!task) throw notFound('Tâche introuvable');
  if (task.plan_id) throw revisionSession();
  if (task.status === 'done') throw conflict('Cette tâche est déjà terminée', 'task_done');
  if (task.calendar_event_id) throw conflict('Cette tâche est déjà planifiée', 'already_scheduled');

  const settings = await getSettings(c.env.DB, a.userId);
  const range = { from: start, to: end };
  const reading = coursesAround(c.env, a.userId, range, settings.timezone, (p) =>
    inBackground(c, p),
  );
  const event = await guardGoogle(() =>
    withGoogle(c.env, a.userId, 'calendar', async (token) => {
      // Dernière vérification : le créneau est-il toujours libre ?
      const [busy, courses] = await Promise.all([
        googleBusy(token, range, settings.timezone, reading),
        reading,
      ]);
      if (busy.length > 0 || courses.busy.some((b) => b.start < end && b.end > start))
        throw conflict('Ce créneau n’est plus libre', 'slot_busy');
      return createEvent(token, {
        summary: task.title,
        description: task.description,
        start: input.start,
        end: input.end,
        timeZone: settings.timezone,
        taskId: task.id,
      });
    }),
  );
  await setTaskSchedule(c.env.DB, a.userId, task.id, {
    start: input.start,
    end: input.end,
    eventId: event.id,
  });
  logEvent(c, {
    level: 'info',
    category: 'sync',
    event: 'calendar_event_created',
    userId: a.userId,
  });
  const updated = await getTask(c.env.DB, a.userId, task.id);
  return c.json({ task: toTask(updated!), event }, 201);
});

/**
 * Déplace un événement Google Agenda (celui d'une tâche planifiée ou n'importe quel événement horaire).
 * Pas de contrôle de disponibilité : l'événement lui-même occupe l'ancien créneau, et déplacer un
 * événement existant sur une plage déjà prise reste permis dans Google Agenda.
 */
calendarRoutes.patch('/events/:eventId', async (c) => {
  const a = auth(c);
  const input = await parseJson(c, rescheduleSchema);
  const start = Date.parse(input.start);
  const end = Date.parse(input.end);
  if (end <= start) throw badRequest('La fin doit suivre le début');
  if (end - start > 12 * 3600_000) throw badRequest('Un événement ne peut pas dépasser 12 heures');
  const eventId = c.req.param('eventId');
  if ((await getTaskByEvent(c.env.DB, a.userId, eventId))?.plan_id) throw revisionSession();
  const settings = await getSettings(c.env.DB, a.userId);
  const event = await guardGoogle(() =>
    withGoogle(c.env, a.userId, 'calendar', (token) =>
      moveEvent(token, eventId, {
        start: input.start,
        end: input.end,
        timeZone: settings.timezone,
      }),
    ),
  );
  await moveTaskSchedule(c.env.DB, a.userId, eventId, input);
  return c.json({ event });
});

calendarRoutes.delete('/schedule/:taskId', async (c) => {
  const a = auth(c);
  const task = await getTask(c.env.DB, a.userId, c.req.param('taskId'));
  if (!task) throw notFound('Tâche introuvable');
  if (task.plan_id) throw revisionSession();
  if (task.calendar_event_id) {
    const eventId = task.calendar_event_id;
    await guardGoogle(() =>
      withGoogle(c.env, a.userId, 'calendar', (token) => deleteEvent(token, eventId)),
    );
  }
  await setTaskSchedule(c.env.DB, a.userId, task.id, { start: null, end: null, eventId: null });
  return c.json({ ok: true });
});

/** Cours annulés encore présents dans Google Agenda, sur la plage affichée. Aucune écriture. */
calendarRoutes.get('/cancelled-courses', async (c) => {
  const range = parseRange(c.req.query('from'), c.req.query('to'));
  const events = await cancelledCourseEvents(c.env, auth(c).userId, range, (p) =>
    inBackground(c, p),
  );
  return c.json({ events });
});

/** Supprime ceux que l'utilisateur a confirmés, s'ils correspondent toujours à un cours annulé. */
calendarRoutes.post('/cancelled-courses/remove', async (c) => {
  const a = auth(c);
  const input = await parseJson(c, cancelledCoursesSchema);
  const events = await cancelledCourseEvents(
    c.env,
    a.userId,
    parseRange(input.from, input.to),
    (p) => inBackground(c, p),
  );
  const ids = input.eventIds.filter((id) => events.some((e) => e.id === id));
  if (ids.length === 0)
    throw conflict('Ce cours n’est plus annulé ou n’est plus dans Google Agenda', 'not_cancelled');
  await guardGoogle(() =>
    withGoogle(c.env, a.userId, 'calendar', async (token) => {
      for (const id of ids) await deleteEvent(token, id);
    }),
  );
  logEvent(c, {
    level: 'info',
    category: 'sync',
    event: 'calendar_cancelled_courses_removed',
    userId: a.userId,
    detail: { count: ids.length },
  });
  return c.json({ removed: ids });
});

/** Réglages de temps libre. Montés séparément sur /api/settings. */
export const settingsRoutes = new Hono<AppEnv>();
settingsRoutes.use('*', requireAuth);

settingsRoutes.get('/', async (c) => c.json(await getSettings(c.env.DB, auth(c).userId)));

settingsRoutes.put('/', async (c) => {
  const input = await parseJson(c, settingsSchema);
  if (!isValidTimeZone(input.timezone))
    throw badRequest('Fuseau horaire invalide', 'invalid_timezone');
  await saveSettings(c.env.DB, auth(c).userId, input);
  return c.json(input);
});
