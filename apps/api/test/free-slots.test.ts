import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/db/settings';
import type { Bindings } from '../src/env';
import {
  PronoteError,
  setPronoteClient,
  type PronoteClient,
  type PronoteSession,
} from '../src/integrations/pronote';
import { getFreeSlots } from '../src/services/agenda';
import { bootstrapAdmin, type Client, connectGoogle, resetDb, userIdOf } from './helpers';
import {
  calendarHandler,
  compose,
  edHandler,
  googleOAuthHandler,
  installFetchMock,
  json,
  newCalendarState,
  newEdState,
  newGoogleState,
  type CalendarMockState,
  type EdMockState,
  type GoogleMockState,
} from './mocks';

/**
 * Créneaux libres et emploi du temps (services/courses.ts). École Directe, Pronote et Google sont simulés.
 * Réglages par défaut : journée de 8 h à 19 h, déjeuner de 12 h à 13 h 30, fuseau Europe/Paris.
 */

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** Lundi 4 janvier 2027, 7 h à Paris. */
const NOW = '2027-01-04T06:00:00Z';

interface Course {
  start_date: string;
  end_date: string;
  matiere: string;
  [key: string]: unknown;
}

let google: GoogleMockState;
let cal: CalendarMockState;
let ed: EdMockState;
let mock: ReturnType<typeof installFetchMock>;
/** Emploi du temps d'École Directe, filtré par semaine demandée. */
let courses: Course[];
/** Semaines demandées à École Directe (« lundi:dimanche »). */
let asked: string[];
let edStatus: number;
let edDelayMs: number;
let googleStatus: number;

const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ['Date'] });

const course = (day: string, from: string, to: string, extra: Record<string, unknown> = {}) => ({
  start_date: `${day} ${from}`,
  end_date: `${day} ${to}`,
  matiere: 'MATHEMATIQUES',
  typeCours: 'COURS',
  isAnnule: false,
  dispense: 0,
  ...extra,
});

beforeEach(async () => {
  at(NOW);
  await resetDb();
  google = newGoogleState();
  cal = newCalendarState();
  ed = newEdState();
  courses = [];
  asked = [];
  edStatus = 200;
  edDelayMs = 0;
  googleStatus = 200;
  mock = installFetchMock(
    compose(
      async (call) => {
        if (!/emploidutemps\.awp$/i.test(call.url.pathname) || !ed.tokenValid) return undefined;
        const { dateDebut, dateFin } = JSON.parse(new URLSearchParams(call.body).get('data')!);
        asked.push(`${dateDebut}:${dateFin}`);
        if (edDelayMs) await new Promise((r) => setTimeout(r, edDelayMs));
        if (edStatus !== 200) return new Response('', { status: edStatus });
        const week = courses.filter(
          (c) => c.start_date >= dateDebut && c.start_date <= `${dateFin} 23:59`,
        );
        return json({ code: 200, token: 'token-2', data: week });
      },
      edHandler(ed),
      googleOAuthHandler(google),
      (call) =>
        googleStatus !== 200 && call.url.pathname === '/calendar/v3/freeBusy'
          ? json({ error: {} }, googleStatus)
          : undefined,
      calendarHandler(cal),
    ),
  );
});
afterEach(() => {
  mock.restore();
  setPronoteClient(null);
  vi.useRealTimers();
});

async function linkEd(c: Client) {
  const res = await c.post('/api/ecoledirecte/link', {
    identifiant: ed.identifiant,
    password: ed.password,
  });
  expect(res.status).toBe(200);
}

async function edAccount(): Promise<Client> {
  const c = await bootstrapAdmin('admin');
  await linkEd(c);
  return c;
}

const freeSlots = (c: Client, from: string, to: string) =>
  c.get(`/api/calendar/free-slots?from=${from}&to=${to}`);

/** Créneaux en heure de Paris : « 04 09:00-12:00 ». */
function paris(slots: { start: string; end: string }[]): string[] {
  const part = (iso: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...options }).format(
      new Date(iso),
    );
  const time = (iso: string) => part(iso, { hour: '2-digit', minute: '2-digit' });
  return slots.map((s) => `${part(s.start, { day: '2-digit' })} ${time(s.start)}-${time(s.end)}`);
}

const MONDAY = ['2027-01-03T23:00:00Z', '2027-01-04T23:00:00Z'] as const;

async function newTask(c: Client, body: Record<string, unknown> = {}): Promise<string> {
  const res = await c.post('/api/tasks', { title: 'Réviser', estimatedMinutes: 60, ...body });
  expect(res.status).toBe(201);
  return res.body.task.id;
}

describe('créneaux libres : cours d’École Directe, sans Google', () => {
  it('retire les cours de la journée', async () => {
    const c = await edAccount();
    courses = [
      course('2027-01-04', '08:00', '10:00'),
      course('2027-01-04', '10:15', '11:15'),
      course('2027-01-04', '14:00', '17:00'),
    ];
    const res = await freeSlots(c, ...MONDAY);
    expect(res.status).toBe(200);
    // 10:00-10:15 est plus court que la durée minimale d'un créneau.
    expect(paris(res.body.slots)).toEqual(['04 11:15-12:00', '04 13:30-14:00', '04 17:00-19:00']);
    expect(res.body.timetableAt).toBeNull();
    expect(asked).toEqual(['2027-01-04:2027-01-10']);
  });

  it('garde libres les cours annulés, les dispenses et les congés', async () => {
    const c = await edAccount();
    courses = [
      course('2027-01-04', '08:00', '09:00', { isAnnule: true }),
      course('2027-01-04', '09:00', '10:00', { isAnnule: '1' }),
      course('2027-01-04', '10:00', '11:00', { dispense: 1 }),
      course('2027-01-04', '08:00', '19:00', { typeCours: 'CONGE', matiere: ' ' }),
      course('2027-01-04', '15:00', '16:00', { typeCours: 'PERMANENCE' }),
      course('2027-01-04', '17:00', '16:00'),
    ];
    const res = await freeSlots(c, ...MONDAY);
    expect(paris(res.body.slots)).toEqual(['04 08:00-12:00', '04 13:30-15:00', '04 16:00-19:00']);
  });

  it('lit chaque semaine d’une période à cheval sur deux semaines', async () => {
    const c = await edAccount();
    courses = [
      course('2027-01-08', '08:00', '18:00'),
      course('2027-01-11', '08:00', '17:00'),
      // Hors de la période demandée.
      course('2027-01-12', '08:00', '17:00'),
    ];
    const res = await freeSlots(c, '2027-01-07T23:00:00Z', '2027-01-11T23:00:00Z');
    expect(asked.sort()).toEqual(['2027-01-04:2027-01-10', '2027-01-11:2027-01-17']);
    expect(paris(res.body.slots).filter((s) => /^(08|11)/.test(s))).toEqual([
      '08 18:00-19:00',
      '11 17:00-19:00',
    ]);
  });

  it('suit l’heure de l’établissement au changement d’heure', async () => {
    at('2027-03-25T06:00:00Z');
    const c = await edAccount();
    courses = [course('2027-03-26', '08:00', '18:00'), course('2027-03-29', '08:00', '18:00')];
    const res = await freeSlots(c, '2027-03-25T23:00:00Z', '2027-03-29T22:00:00Z');
    const slots = res.body.slots.filter((s: any) => /-(26|29)T/.test(s.start));
    // 18:00 à Paris : UTC+1 le vendredi, UTC+2 le lundi.
    expect(slots.map((s: any) => s.start)).toEqual([
      '2027-03-26T17:00:00.000Z',
      '2027-03-29T16:00:00.000Z',
    ]);
  });

  it('ne propose rien dans le passé', async () => {
    const c = await edAccount();
    const past = await freeSlots(c, '2027-01-02T00:00:00Z', '2027-01-03T00:00:00Z');
    expect(past.body).toEqual({ slots: [], timetableAt: null });
    expect(asked).toEqual([]);
    at('2027-01-04T09:30:00Z');
    const today = await freeSlots(c, ...MONDAY);
    expect(paris(today.body.slots)[0]).toBe('04 10:30-12:00');
  });

  it('sans compte scolaire ni Google, demande d’en relier un', async () => {
    const c = await bootstrapAdmin('admin');
    const res = await freeSlots(c, ...MONDAY);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('google_not_connected');
  });
});

describe('copies de l’emploi du temps', () => {
  it('réutilise celle de l’agenda pendant une heure', async () => {
    const c = await edAccount();
    courses = [course('2027-01-04', '08:00', '19:00')];
    await c.get('/api/ecoledirecte/timetable/courses?start=2027-01-04&end=2027-01-10');
    expect((await freeSlots(c, ...MONDAY)).body.slots).toEqual([]);
    at('2027-01-04T06:59:00Z');
    await freeSlots(c, ...MONDAY);
    expect(asked).toHaveLength(1);

    courses = [];
    at('2027-01-04T07:01:00Z');
    expect((await freeSlots(c, ...MONDAY)).body.slots).toHaveLength(2);
    expect(asked).toHaveLength(2);
  });

  it('sert une copie plus ancienne, avec sa date, quand École Directe est en panne', async () => {
    const c = await edAccount();
    courses = [course('2027-01-06', '08:00', '19:00')];
    const wednesday = ['2027-01-05T23:00:00Z', '2027-01-06T23:00:00Z'] as const;
    await freeSlots(c, ...wednesday);
    edStatus = 522;
    at('2027-01-05T18:00:00Z');
    const res = await freeSlots(c, ...wednesday);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ slots: [], timetableAt: new Date(NOW).toISOString() });
  });

  it('sans copie, une panne est une erreur : aucun créneau, puis un nouvel essai réussit', async () => {
    const c = await edAccount();
    edStatus = 522;
    const res = await freeSlots(c, ...MONDAY);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('timetable_unavailable');
    // Le reste de l'accueil n'est pas touché.
    const today = await c.get('/api/dashboard/today');
    expect(today.status).toBe(200);
    expect(today.body.freeSlots).toEqual({ ok: false, error: 'timetable_unavailable' });
    edStatus = 200;
    expect((await freeSlots(c, ...MONDAY)).status).toBe(200);
  });

  it('n’utilise pas une copie si une semaine de la période manque', async () => {
    const c = await edAccount();
    await freeSlots(c, ...MONDAY);
    at('2027-01-04T10:00:00Z');
    edStatus = 522;
    const res = await freeSlots(c, '2027-01-04T10:00:00Z', '2027-01-13T23:00:00Z');
    expect(res.status).toBe(502);
  });

  it('École Directe trop lent : erreur, puis la réponse arrivée en fond sert au nouvel essai', async () => {
    const c = await edAccount();
    courses = [course('2027-01-04', '08:00', '18:00')];
    edDelayMs = 5_500;
    expect((await freeSlots(c, ...MONDAY)).body.error.code).toBe('timetable_unavailable');
    await vi.waitFor(
      async () => {
        const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM ed_cache').first<any>();
        expect(row.n).toBe(1);
      },
      { timeout: 3_000 },
    );
    expect(paris((await freeSlots(c, ...MONDAY)).body.slots)).toEqual(['04 18:00-19:00']);
    expect(asked).toHaveLength(1);
  }, 15_000);

  it('session École Directe expirée : reconnexion demandée, sauf si une copie existe', async () => {
    const c = await edAccount();
    ed.tokenValid = false;
    const res = await freeSlots(c, ...MONDAY);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('reauth_required');

    await linkEd(c);
    await freeSlots(c, ...MONDAY);
    ed.tokenValid = false;
    at('2027-01-04T08:00:00Z');
    const copy = await freeSlots(c, ...MONDAY);
    expect(copy.status).toBe(200);
    expect(copy.body.timetableAt).toBe(new Date(NOW).toISOString());
  });
});

describe('cours et Google Agenda', () => {
  it('retire les deux', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    courses = [course('2027-01-04', '08:00', '12:00')];
    cal.busy = [{ start: '2027-01-04T14:00:00Z', end: '2027-01-04T17:00:00Z' }];
    const res = await freeSlots(c, ...MONDAY);
    expect(paris(res.body.slots)).toEqual(['04 13:30-15:00', '04 18:00-19:00']);
  });

  it('Google relié mais en panne est une erreur, même avec un emploi du temps', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    googleStatus = 500;
    const res = await freeSlots(c, ...MONDAY);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('google_error');
  });

  it('ne propose pas une tâche pendant un cours', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    courses = [course('2027-01-04', '08:00', '18:00')];
    await newTask(c);
    const res = await c.get('/api/calendar/suggestions?days=3');
    expect(paris(res.body.suggestions)).toEqual(['04 18:00-19:00']);
    expect(res.body.timetableAt).toBeNull();
  });

  it('refuse de planifier pendant un cours, sans rien créer dans Google', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    courses = [
      course('2027-01-04', '14:00', '15:00'),
      course('2027-01-04', '16:00', '17:00', { isAnnule: true }),
    ];
    const taskId = await newTask(c);
    const schedule = (start: string, end: string) =>
      c.post('/api/calendar/schedule', { taskId, start, end });

    const busy = await schedule('2027-01-04T13:30:00Z', '2027-01-04T14:30:00Z');
    expect(busy.status).toBe(409);
    expect(busy.body.error).toMatchObject({
      code: 'slot_busy',
      message: 'Vous avez cours à cette heure : MATHEMATIQUES',
    });
    expect(cal.created).toHaveLength(0);

    // Juste après le cours, puis sur le cours annulé.
    expect((await schedule('2027-01-04T14:00:00Z', '2027-01-04T16:00:00Z')).status).toBe(201);
    expect(cal.created).toHaveLength(1);
  });

  it('ne planifie pas quand l’emploi du temps est illisible', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    const taskId = await newTask(c);
    edStatus = 522;
    const res = await c.post('/api/calendar/schedule', {
      taskId,
      start: '2027-01-04T17:00:00Z',
      end: '2027-01-04T18:00:00Z',
    });
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('timetable_unavailable');
    expect(cal.created).toHaveLength(0);
  });
});

describe('limites du plan gratuit de Cloudflare', () => {
  it('31 jours : bien en dessous de 50 requêtes externes et 50 requêtes D1', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    const userId = await userIdOf('admin');
    const before = mock.calls.length;
    let queries = 0;
    const DB = {
      prepare: (sql: string) => {
        queries += 1;
        return env.DB.prepare(sql);
      },
      batch: (list: D1PreparedStatement[]) => env.DB.batch(list),
    } as unknown as D1Database;
    const tasks: Promise<unknown>[] = [];
    const now = Date.now();
    await getFreeSlots(
      { ...env, DB } as Bindings,
      userId,
      now,
      now + 31 * DAY,
      async (task) => void tasks.push(task),
      DEFAULT_SETTINGS,
    );
    await Promise.all(tasks);
    expect(asked).toHaveLength(5);
    expect(mock.calls.length - before).toBeLessThanOrEqual(8);
    expect(queries).toBeLessThanOrEqual(20);
  });
});

describe('créneaux libres avec Pronote', () => {
  const local = (iso: string) => new Date(`${iso}:00`);
  const lesson = (start: string, end: string, extra: Record<string, unknown> = {}) => ({
    id: start,
    is: 'lesson',
    startDate: local(start),
    endDate: local(end),
    canceled: false,
    exempted: false,
    teacherNames: [],
    classrooms: [],
    groupNames: [],
    subject: { id: 'M', name: 'MATHÉMATIQUES', inGroups: false },
    ...extra,
  });
  let lessons: ReturnType<typeof lesson>[];
  let reads: string[];
  let failing: boolean;

  beforeEach(() => {
    lessons = [];
    reads = [];
    failing = false;
    const session = { user: { resources: [{ id: 'R1' }] } } as unknown as PronoteSession;
    const login = (username: string, deviceUUID: string) => ({
      session,
      credentials: {
        url: 'https://0000000a.index-education.net/pronote',
        kind: 'student' as const,
        username,
        token: 'jeton',
        deviceUUID,
      },
      displayName: 'DUPONT Camille',
      resources: [{ id: 'R1', name: 'DUPONT Camille', className: '1G3', establishment: 'Lycée' }],
    });
    setPronoteClient({
      loginPassword: async (input: any) => login(input.username, input.deviceUUID),
      loginToken: async (credentials: any) => login(credentials.username, credentials.deviceUUID),
      restore: () => session,
      save: () => ({ information: {}, instance: {}, user: {}, resourceId: 'R1' }),
      useResource() {},
      lessons: async (_session: PronoteSession, start: Date, end: Date) => {
        reads.push(`${start.getDate()}-${end.getDate()}`);
        if (failing) throw new PronoteError('unavailable');
        return lessons.filter((l) => l.startDate >= start && l.startDate <= end);
      },
    } as unknown as PronoteClient);
  });

  async function linkPronote(c: Client) {
    const res = await c.post('/api/pronote/link', {
      url: 'https://0000000a.index-education.net/pronote/eleve.html',
      kind: 'student',
      identifiant: 'camille.dupont',
      password: 'secret',
    });
    expect(res.status).toBe(200);
  }

  it('retire les cours, sauf annulés et dispensés, et réutilise la copie de l’agenda', async () => {
    const c = await bootstrapAdmin('admin');
    await linkPronote(c);
    lessons = [
      lesson('2027-01-04T08:00', '2027-01-04T10:00'),
      lesson('2027-01-04T10:00', '2027-01-04T11:00', { canceled: true }),
      lesson('2027-01-04T14:00', '2027-01-04T15:00', { exempted: true }),
      lesson('2027-01-04T16:00', '2027-01-04T17:00'),
    ];
    await c.get('/api/pronote/timetable/courses?start=2027-01-04&end=2027-01-10');
    const res = await freeSlots(c, ...MONDAY);
    expect(paris(res.body.slots)).toEqual(['04 10:00-12:00', '04 13:30-16:00', '04 17:00-19:00']);
    expect(reads).toEqual(['4-10']);
  });

  it('lit plusieurs semaines l’une après l’autre, puis sert les copies pendant une panne', async () => {
    const c = await bootstrapAdmin('admin');
    await linkPronote(c);
    lessons = [lesson('2027-01-11T08:00', '2027-01-11T18:00')];
    const range = ['2027-01-04T23:00:00Z', '2027-01-11T23:00:00Z'] as const;
    const first = await freeSlots(c, ...range);
    expect(paris(first.body.slots).at(-1)).toBe('11 18:00-19:00');
    expect(reads).toEqual(['4-10', '11-17']);

    failing = true;
    at('2027-01-04T12:00:00Z');
    const copy = await freeSlots(c, ...range);
    expect(copy.body.slots).toEqual(first.body.slots);
    expect(copy.body.timetableAt).toBe(new Date(NOW).toISOString());
  });

  it('sans copie, une panne de Pronote est une erreur', async () => {
    const c = await bootstrapAdmin('admin');
    await linkPronote(c);
    failing = true;
    const res = await freeSlots(c, ...MONDAY);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('pronote_unavailable');
  });

  it('École Directe rattaché aussi : seul son emploi du temps, celui affiché, compte', async () => {
    const c = await bootstrapAdmin('admin');
    await linkPronote(c);
    await linkEd(c);
    lessons = [lesson('2027-01-04T08:00', '2027-01-04T19:00')];
    const res = await freeSlots(c, ...MONDAY);
    expect(paris(res.body.slots)).toEqual(['04 08:00-12:00', '04 13:30-19:00']);
    expect(reads).toEqual([]);
  });
});
