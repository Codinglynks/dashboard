import type { CalendarEvent } from '@panel/shared';
import { googleJson } from './api';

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
