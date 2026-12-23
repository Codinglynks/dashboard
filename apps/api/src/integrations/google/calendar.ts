import type { CalendarEvent } from '@panel/shared';
import { GoogleApiError, googleJson } from './api';

const BASE = 'https://www.googleapis.com/calendar/v3';

export interface BusyRange {
  start: string;
  end: string;
}

/** Plages occupées du calendrier principal (API freeBusy). */
export async function freeBusy(
  token: string,
  p: { timeMin: string; timeMax: string; timeZone: string },
): Promise<BusyRange[]> {
  const data = await googleJson<{ calendars?: Record<string, { busy?: BusyRange[] }> }>(
    token,
    `${BASE}/freeBusy`,
    {
      method: 'POST',
      body: {
        timeMin: p.timeMin,
        timeMax: p.timeMax,
        timeZone: p.timeZone,
        items: [{ id: 'primary' }],
      },
    },
  );
  return data?.calendars?.primary?.busy ?? [];
}

interface RawEvent {
  id: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
}

export async function listEvents(
  token: string,
  p: { timeMin: string; timeMax: string },
): Promise<CalendarEvent[]> {
  const q = new URLSearchParams({
    timeMin: p.timeMin,
    timeMax: p.timeMax,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '100',
  });
  const data = await googleJson<{ items?: RawEvent[] }>(
    token,
    `${BASE}/calendars/primary/events?${q}`,
  );
  return (data?.items ?? [])
    .filter((e) => e.status !== 'cancelled' && (e.start?.dateTime || e.start?.date))
    .map((e) => ({
      id: e.id,
      title: e.summary ?? '(sans titre)',
      start: (e.start?.dateTime ?? e.start?.date) as string,
      end: (e.end?.dateTime ?? e.end?.date ?? e.start?.dateTime ?? e.start?.date) as string,
      allDay: !e.start?.dateTime,
      location: e.location ?? null,
      htmlLink: e.htmlLink ?? null,
      taskId: e.extendedProperties?.private?.panelTaskId ?? null,
      planId: e.extendedProperties?.private?.panelPlanId ?? null,
    }));
}

export interface BusyEvent {
  id: string;
  title: string;
  /** Date et heure ISO, ou jour (AAAA-MM-JJ) d'un événement sur la journée. */
  start: string;
  end: string;
}

/** Événements qui occupent l'agenda, comme freeBusy : ni annulés, ni refusés, ni marqués « disponible ». */
export async function listBusyEvents(
  token: string,
  p: { timeMin: string; timeMax: string },
): Promise<BusyEvent[]> {
  const q = new URLSearchParams({
    timeMin: p.timeMin,
    timeMax: p.timeMax,
    singleEvents: 'true',
    maxResults: '2500',
    fields: 'items(id,summary,status,transparency,start,end,attendees(self,responseStatus))',
  });
  const data = await googleJson<{
    items?: (RawEvent & {
      transparency?: string;
      attendees?: { self?: boolean; responseStatus?: string }[];
    })[];
  }>(token, `${BASE}/calendars/primary/events?${q}`);
  return (data?.items ?? [])
    .filter(
      (e) =>
        e.status !== 'cancelled' &&
        e.transparency !== 'transparent' &&
        !e.attendees?.some((a) => a.self && a.responseStatus === 'declined'),
    )
    .map((e) => ({
      id: e.id,
      title: e.summary ?? '(sans titre)',
      start: e.start?.dateTime ?? e.start?.date ?? '',
      end: e.end?.dateTime ?? e.end?.date ?? '',
    }))
    .filter((e) => e.start && e.end);
}

export async function createEvent(
  token: string,
  e: {
    summary: string;
    description?: string | null;
    start: string;
    end: string;
    timeZone: string;
    taskId: string;
  },
): Promise<{ id: string; htmlLink: string | null }> {
  const data = await googleJson<{ id: string; htmlLink?: string }>(
    token,
    `${BASE}/calendars/primary/events`,
    {
      method: 'POST',
      body: {
        summary: e.summary,
        description: e.description ?? undefined,
        start: { dateTime: e.start, timeZone: e.timeZone },
        end: { dateTime: e.end, timeZone: e.timeZone },
        extendedProperties: { private: { panelTaskId: e.taskId } },
      },
    },
  );
  if (!data?.id) throw new Error('Réponse Calendar inattendue');
  return { id: data.id, htmlLink: data.htmlLink ?? null };
}

export async function deleteEvent(token: string, eventId: string): Promise<void> {
  try {
    await googleJson(token, `${BASE}/calendars/primary/events/${encodeURIComponent(eventId)}`, {
      method: 'DELETE',
    });
  } catch (err) {
    // Déjà supprimé côté Google : l'objectif est atteint.
    if (err instanceof Error && /Google API (404|410)/.test(err.message)) return;
    throw err;
  }
}

/** Déplace un événement (seuls début et fin changent). */
export async function moveEvent(
  token: string,
  eventId: string,
  p: { start: string; end: string; timeZone: string },
): Promise<{ id: string; htmlLink: string | null }> {
  const data = await googleJson<{ id: string; htmlLink?: string }>(
    token,
    `${BASE}/calendars/primary/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      body: {
        start: { dateTime: p.start, timeZone: p.timeZone },
        end: { dateTime: p.end, timeZone: p.timeZone },
      },
    },
  );
  if (!data?.id) throw new Error('Réponse Calendar inattendue');
  return { id: data.id, htmlLink: data.htmlLink ?? null };
}

// --- Séances de révision --------------------------------------------------------------------------------------

/** Marque des événements créés pour une séance : les lire d'un coup, sans jamais chercher par titre. */
const SESSION_MARK = 'panelRevision=1';

export interface SessionEvent {
  /** Choisi par Panel, toujours le même pour une séance : un second envoi ne crée pas de doublon. */
  id: string;
  title: string;
  description: string;
  start: string;
  end: string;
  timeZone: string;
  taskId: string;
  planId: string;
}

const isStatus = (err: unknown, ...statuses: number[]) =>
  err instanceof GoogleApiError && statuses.includes(err.status);

/**
 * Crée ou met à jour l'événement d'une séance. `known` : il existe déjà dans l'agenda, à la connaissance de Panel.
 * Un événement que Google avait déjà (réponse perdue) est repris, un événement annulé est rétabli.
 */
export async function putSessionEvent(
  token: string,
  e: SessionEvent,
  known: boolean,
): Promise<void> {
  const [mark = '', value = ''] = SESSION_MARK.split('=');
  const body = {
    summary: e.title,
    description: e.description,
    start: { dateTime: e.start, timeZone: e.timeZone },
    end: { dateTime: e.end, timeZone: e.timeZone },
    extendedProperties: {
      private: { panelTaskId: e.taskId, panelPlanId: e.planId, [mark]: value },
    },
  };
  const url = `${BASE}/calendars/primary/events`;
  const insert = () => googleJson(token, url, { method: 'POST', body: { id: e.id, ...body } });
  // `date: null` : l'événement a pu être passé sur la journée entière dans Google Agenda.
  const update = () =>
    googleJson(token, `${url}/${e.id}`, {
      method: 'PATCH',
      body: {
        ...body,
        start: { ...body.start, date: null },
        end: { ...body.end, date: null },
        status: 'confirmed',
      },
    });
  try {
    await (known ? update() : insert());
  } catch (err) {
    if (known && isStatus(err, 404, 410)) await insert();
    else if (!known && isStatus(err, 409)) await update();
    else throw err;
  }
}

/** Heures d'un événement (ms), `null` s'il est passé sur la journée entière. */
export type EventTime = { start: number; end: number } | null;

const timeOf = (e: RawEvent): EventTime =>
  e.start?.dateTime && e.end?.dateTime
    ? { start: Date.parse(e.start.dateTime), end: Date.parse(e.end.dateTime) }
    : null;

/** Heures des séances de révision à partir de `timeMin`, par identifiant d'événement. */
export async function listSessionEvents(
  token: string,
  timeMin: string,
): Promise<Map<string, EventTime>> {
  const q = new URLSearchParams({
    timeMin,
    privateExtendedProperty: SESSION_MARK,
    maxResults: '2500',
    fields: 'items(id,status,start,end)',
  });
  const data = await googleJson<{ items?: RawEvent[] }>(
    token,
    `${BASE}/calendars/primary/events?${q}`,
  );
  return new Map(
    (data?.items ?? []).filter((e) => e.status !== 'cancelled').map((e) => [e.id, timeOf(e)]),
  );
}

/** Heures d'un événement, ou `deleted` s'il n'est plus dans l'agenda. */
export async function getEventTime(token: string, eventId: string): Promise<EventTime | 'deleted'> {
  try {
    const e = await googleJson<RawEvent>(
      token,
      `${BASE}/calendars/primary/events/${encodeURIComponent(eventId)}`,
    );
    if (!e?.id) throw new Error('Réponse Calendar inattendue');
    return e.status === 'cancelled' ? 'deleted' : timeOf(e);
  } catch (err) {
    if (isStatus(err, 404, 410)) return 'deleted';
    throw err;
  }
}
