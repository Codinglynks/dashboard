/**
 * Séances de révision dans Google Agenda, dans les deux sens. Panel enregistre d'abord (`calendar_state`), puis envoie :
 * ce qui échoue reste à envoyer ou à retirer, et repart au prochain appel. Seuls les événements créés pour une séance
 * sont touchés, par leur identifiant.
 */
import {
  addPlanToCalendar,
  claimCalendarCheck,
  deleteEmptyPlans,
  followStatement,
  forgetStatement,
  listSynced,
  listUnsent,
  removedStatement,
  sentStatement,
} from '../db/revision';
import { getSettings } from '../db/settings';
import type { TaskRow } from '../db/tasks';
import { getIdentity } from '../db/users';
import type { Bindings } from '../env';
import { GoogleApiError, withGoogle } from '../integrations/google/api';
import {
  deleteEvent,
  type EventTime,
  getEventTime,
  listSessionEvents,
  putSessionEvent,
} from '../integrations/google/calendar';
import { featuresOf, GoogleAccessError, readGoogleData } from '../integrations/google/tokens';
import { googleEnabled } from '../lib/google-config';
import { mapGoogleError } from '../lib/google-errors';
import { conflict } from '../lib/http';
import { writeLog } from '../lib/logger';
import { localDateStr, longDay } from '../lib/time';

/** Séances envoyées, et événements vérifiés un par un, par appel (50 sous-requêtes au plus sur le plan gratuit). */
export const MAX_SENT = 12;
export const MAX_CHECKED = 12;
/** Délai entre deux lectures automatiques de Google Agenda. */
const CHECK_EVERY_MS = 5 * 60_000;

/** Google Agenda est relié : les nouvelles séances y vont aussi. */
export async function usesCalendar(env: Bindings, userId: string): Promise<boolean> {
  const identity = googleEnabled(env) ? await getIdentity(env.DB, userId, 'google') : null;
  return identity !== null && featuresOf(await readGoogleData(env, identity)).calendar;
}

/** Tiré de l'identifiant de la séance (caractères a-v et 0-9 seulement, imposés par Google). */
export const sessionEventId = (taskId: string) => `panel${taskId.replace(/-/g, '')}`;

const message = (err: unknown) =>
  mapGoogleError(err)?.message ?? 'Google est momentanément indisponible';

/** Inutile d'essayer les séances suivantes : accès refusé ou quota dépassé. */
const isBlocking = (err: unknown) =>
  err instanceof GoogleApiError && [401, 403, 429].includes(err.status);

async function logFailure(env: Bindings, userId: string, event: string, err: unknown) {
  await writeLog(env.DB, {
    level: 'warn',
    category: 'sync',
    event,
    userId,
    method: 'google',
    detail: {
      reason:
        err instanceof GoogleAccessError
          ? err.code
          : err instanceof GoogleApiError
            ? `http_${err.status}`
            : 'network',
    },
  });
}

async function send(token: string, row: TaskRow, tz: string): Promise<void> {
  const eventId = sessionEventId(row.id);
  if (row.calendar_state === 'removing') return deleteEvent(token, eventId);
  await putSessionEvent(
    token,
    {
      id: eventId,
      title: row.status === 'done' ? `Fait : ${row.title}` : row.title,
      description: [
        row.description,
        `Pour le contrôle de ${row.linked_subject} du ${longDay(row.linked_date!)}.`,
      ]
        .filter(Boolean)
        .join('\n\n'),
      start: row.scheduled_start!,
      end: row.scheduled_end!,
      timeZone: tz,
      taskId: row.id,
      planId: row.plan_id!,
    },
    row.calendar_event_id !== null,
  );
}

export interface CalendarOutcome {
  /** Des séances ont été envoyées, retirées, déplacées ou supprimées. */
  changed: boolean;
  /** Message de la dernière erreur, `null` si tout est passé. */
  error: string | null;
}

/** Envoie les séances en attente et retire celles supprimées dans Panel. Un échec n'arrête pas les autres. */
export async function sendSessions(env: Bindings, userId: string): Promise<CalendarOutcome> {
  const rows = await listUnsent(env.DB, userId, MAX_SENT);
  if (rows.length === 0) return { changed: false, error: null };
  const { timezone } = await getSettings(env.DB, userId);
  const sent = new Map<string, D1PreparedStatement>();
  let failure: unknown = null;
  try {
    await withGoogle(env, userId, 'calendar', async (token) => {
      failure = null;
      for (const row of rows) {
        if (sent.has(row.id)) continue;
        try {
          await send(token, row, timezone);
          sent.set(
            row.id,
            row.calendar_state === 'removing'
              ? removedStatement(env.DB, row)
              : sentStatement(env.DB, row, sessionEventId(row.id)),
          );
        } catch (err) {
          if (isBlocking(err)) throw err;
          failure = err;
        }
      }
    });
  } catch (err) {
    failure = err;
  }
  if (sent.size > 0) await env.DB.batch([...sent.values()]);
  if (failure) await logFailure(env, userId, 'revision_calendar_send_error', failure);
  return { changed: sent.size > 0, error: failure ? message(failure) : null };
}

/** Reprend dans Panel les séances déplacées ou supprimées dans Google Agenda. */
async function followCalendar(env: Bindings, userId: string): Promise<CalendarOutcome> {
  const { timezone } = await getSettings(env.DB, userId);
  const rows = await listSynced(env.DB, userId, localDateStr(Date.now(), timezone));
  if (rows.length === 0) return { changed: false, error: null };
  const statements: D1PreparedStatement[] = [];
  const follow = (row: TaskRow, time: EventTime) => {
    if (!time || time.end <= time.start) return;
    const same =
      time.start === Date.parse(row.scheduled_start!) &&
      time.end === Date.parse(row.scheduled_end!);
    if (!same) statements.push(followStatement(env.DB, row, time, timezone));
  };
  let failure: unknown = null;
  try {
    await withGoogle(env, userId, 'calendar', async (token) => {
      statements.length = 0;
      const first = Date.parse(rows[0]!.scheduled_start!);
      const events = await listSessionEvents(token, new Date(first - 86400_000).toISOString());
      const missing: TaskRow[] = [];
      for (const row of rows) {
        const time = events.get(sessionEventId(row.id));
        if (time === undefined) missing.push(row);
        else follow(row, time);
      }
      // Absent de la liste ne veut pas dire supprimé : chaque séance est vérifiée avant de disparaître de Panel.
      for (const row of missing.slice(0, MAX_CHECKED)) {
        const time = await getEventTime(token, sessionEventId(row.id));
        if (time === 'deleted') statements.push(forgetStatement(env.DB, row));
        else follow(row, time);
      }
    });
  } catch (err) {
    failure = err;
  }
  if (statements.length > 0) {
    await env.DB.batch([...statements, deleteEmptyPlans(env.DB, userId)]);
  }
  if (failure) await logFailure(env, userId, 'revision_calendar_read_error', failure);
  return { changed: statements.length > 0, error: failure ? message(failure) : null };
}

/**
 * Met Panel et Google Agenda d'accord : ce qui attend dans Panel part d'abord, puis Google Agenda est lu, au plus
 * toutes les 5 minutes sauf si l'utilisateur rafraîchit lui-même.
 */
export async function syncCalendar(
  env: Bindings,
  userId: string,
  force: boolean,
): Promise<CalendarOutcome> {
  const sent = await sendSessions(env, userId);
  const now = Date.now();
  const due = await claimCalendarCheck(env.DB, userId, now, force ? now : now - CHECK_EVERY_MS);
  if (!due) return sent;
  const read = await followCalendar(env, userId);
  return { changed: sent.changed || read.changed, error: sent.error ?? read.error };
}

/** « Ajouter à Google Agenda », ou nouvel essai après un échec. */
export async function sendPlan(
  env: Bindings,
  userId: string,
  planId: string,
): Promise<CalendarOutcome> {
  if (!(await usesCalendar(env, userId))) {
    throw conflict('Google Agenda n’est pas relié.', 'google_not_connected');
  }
  await addPlanToCalendar(env.DB, userId, planId);
  return sendSessions(env, userId);
}
