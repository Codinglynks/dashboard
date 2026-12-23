import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PronoteError, setPronoteClient, type PronoteClient } from '../src/integrations/pronote';
import { bootstrapAdmin, connectGoogle, resetDb, type Client } from './helpers';
import {
  calendarHandler,
  compose,
  edHandler,
  googleOAuthHandler,
  installFetchMock,
  newCalendarState,
  newEdState,
  newGoogleState,
  type CalendarMockState,
  type EdMockState,
} from './mocks';

/** Créneaux libres et cours : École Directe, Pronote, avec ou sans Google Calendar (tous simulés). */

let ed: EdMockState;
let cal: CalendarMockState;
let mock: ReturnType<typeof installFetchMock>;
/** École Directe en panne (statut HTTP) ou lent (ms), sur les lectures seulement. */
let failWith: number | null;
let delayMs: number;

const SETTINGS = {
  timezone: 'Europe/Paris',
  dayStart: '08:00',
  dayEnd: '18:00',
  breaks: [],
  lunchEnabled: true,
  lunchStart: '12:00',
  lunchEnd: '13:00',
  excludedDays: [0, 6],
  minSlotMinutes: 30,
};

// Lundi 11 janvier 2027 (heure d'hiver : UTC+1).
const MONDAY = '2027-01-11';
const course = (start: string, end: string, extra: object = {}, day = MONDAY) => ({
  id: 1,
  typeCours: 'COURS',
  matiere: 'MATHEMATIQUES',
  start_date: `${day} ${start}`,
  end_date: `${day} ${end}`,
  isAnnule: false,
  ...extra,
});

beforeEach(async () => {
  await resetDb();
  ed = newEdState({ courses: [course('08:00', '10:00'), course('14:00', '18:00')] });
  cal = newCalendarState();
  failWith = null;
  delayMs = 0;
  const edMock = edHandler(ed);
  mock = installFetchMock(
    compose(googleOAuthHandler(newGoogleState()), calendarHandler(cal), async (call) => {
      if (/emploidutemps/.test(call.url.pathname)) {
        if (failWith) return new Response('', { status: failWith });
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      }
      return edMock(call);
    }),
  );
});
afterEach(() => {
  mock.restore();
  setPronoteClient(null);
});

async function user(opts: { school?: boolean; google?: boolean } = {}): Promise<Client> {
  const c = await bootstrapAdmin('admin');
  await c.put('/api/settings', SETTINGS);
  if (opts.school !== false) {
    const res = await c.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    expect(res.status).toBe(200);
  }
  if (opts.google) await connectGoogle(c, 'calendar');
  return c;
}

const paris = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  hour: '2-digit',
  minute: '2-digit',
});
const range = (day = MONDAY, days = 1) => {
  const from = Date.parse(`${day}T00:00:00+01:00`);
  return `from=${new Date(from).toISOString()}&to=${new Date(from + days * 86400_000).toISOString()}`;
};
async function slots(c: Client, query = range()) {
  const res = await c.get(`/api/calendar/free-slots?${query}`);
  expect(res.status).toBe(200);
  return {
    list: res.body.slots.map(
      (s: { start: string; end: string }) =>
        `${paris.format(new Date(s.start))}-${paris.format(new Date(s.end))}`,
    ) as string[],
    issue: res.body.coursesIssue,
  };
}
const ageCache = (ms: number) =>
  env.DB.prepare('UPDATE ed_cache SET fetched_at = fetched_at - ?').bind(ms).run();
const HOUR = 3600_000;
const ALL_DAY = ['08:00-12:00', '13:00-18:00'];
const WITH_COURSES = ['10:00-12:00', '13:00-14:00'];

describe('créneaux libres avec École Directe', () => {
  it('sans Google Calendar : réglages et cours', async () => {
    expect(await slots(await user())).toEqual({ list: WITH_COURSES, issue: null });
  });

  it('avec Google Calendar : un cours présent des deux côtés ne compte qu’une fois', async () => {
    const c = await user({ google: true });
    cal.busy = [
      { start: `${MONDAY}T07:00:00Z`, end: `${MONDAY}T09:00:00Z` }, // le cours de 8 h
      { start: `${MONDAY}T10:00:00Z`, end: `${MONDAY}T10:30:00Z` }, // un rendez-vous à 11 h
    ];
    expect((await slots(c)).list).toEqual(['10:00-11:00', '11:30-12:00', '13:00-14:00']);
  });

  it('un cours annulé et une permanence sont libres', async () => {
    ed.courses = [
      course('08:00', '10:00', { isAnnule: true }),
      course('10:00', '11:00'),
      course('14:00', '18:00', { typeCours: 'PERMANENCE', matiere: 'PERMANENCE' }),
    ];
    expect((await slots(await user())).list).toEqual(['08:00-10:00', '11:00-12:00', '13:00-18:00']);
  });

  it('plusieurs semaines : un seul appel, puis le cache partagé avec l’emploi du temps', async () => {
    ed.courses!.push(course('08:00', '18:00', {}, '2027-01-18'));
    const c = await user();
    const { list } = await slots(c, range(MONDAY, 8));
    // Lundi 11, quatre jours sans cours, puis lundi 18 occupé toute la journée.
    expect(list).toEqual([...WITH_COURSES, ...Array(4).fill(ALL_DAY).flat()]);
    expect(ed.timetableCalls).toEqual([
      expect.objectContaining({ dateDebut: '2027-01-11', dateFin: '2027-01-24' }),
    ]);
    const week = await c.get('/api/ecoledirecte/timetable/courses?start=2027-01-11&end=2027-01-17');
    expect(week.body.courses).toHaveLength(2);
    await slots(c);
    expect(ed.timetableCalls).toHaveLength(1);
  });

  it('l’emploi du temps n’est pas lu quand les réglages excluent toute la période', async () => {
    const c = await user();
    expect(await slots(c, range('2027-01-16', 2))).toEqual({ list: [], issue: null });
    expect(ed.timetableCalls).toHaveLength(0);
  });

  it('suit l’élève sélectionné', async () => {
    ed.typeCompte = '1';
    ed.students = [
      { id: 501, prenom: 'Camille', nom: 'Dupont' },
      { id: 502, prenom: 'Lou', nom: 'Dupont' },
    ];
    const c = await user();
    expect(await slots(c)).toEqual({
      list: ALL_DAY,
      issue: { reason: 'student', school: 'ecoledirecte' },
    });
    await c.put('/api/ecoledirecte/student', { studentId: 501 });
    expect((await slots(c)).list).toEqual(WITH_COURSES);
    ed.courses = [course('08:00', '12:00')];
    await c.put('/api/ecoledirecte/student', { studentId: 502 });
    expect((await slots(c)).list).toEqual(['13:00-18:00']);
  });
});

describe('emploi du temps indisponible', () => {
  const issue = (reason: string) => ({ reason, school: 'ecoledirecte' });

  it('session expirée : créneaux signalés comme calculés sans les cours', async () => {
    const c = await user();
    expect((await slots(c)).issue).toBeNull();
    await ageCache(HOUR);
    ed.tokenValid = false;
    const expected = { list: ALL_DAY, issue: issue('reauth') };
    expect(await slots(c)).toEqual(expected);
    // Session connue comme expirée : École Directe n'est plus appelé.
    const calls = ed.timetableCalls.length;
    expect(await slots(c)).toEqual(expected);
    expect(ed.timetableCalls).toHaveLength(calls);
  });

  it('panne sans copie, puis avec une copie récente, ancienne et partielle', async () => {
    const c = await user();
    failWith = 522;
    expect(await slots(c)).toEqual({ list: ALL_DAY, issue: issue('unavailable') });
    failWith = null;
    await slots(c);
    failWith = 522;
    await ageCache(2 * HOUR);
    expect(await slots(c)).toEqual({ list: WITH_COURSES, issue: null });
    await ageCache(48 * HOUR);
    const old = await slots(c);
    expect(old.list).toEqual(WITH_COURSES);
    expect(old.issue).toMatchObject(issue('outdated'));
    expect(Date.now() - Date.parse(old.issue.fetchedAt)).toBeGreaterThan(48 * HOUR);
    expect((await slots(c, range(MONDAY, 8))).issue).toEqual(issue('partial'));
  });

  it('École Directe lent : la copie récente est servie sans attendre', async () => {
    const c = await user();
    await slots(c);
    await ageCache(HOUR);
    delayMs = 4_000;
    const started = Date.now();
    expect(await slots(c)).toEqual({ list: WITH_COURSES, issue: null });
    expect(Date.now() - started).toBeLessThan(3_500);
  });

  it('un tableau de bord ne dépend pas de l’emploi du temps', async () => {
    const c = await user();
    failWith = 522;
    expect((await c.get('/api/dashboard/today')).status).toBe(200);
    expect(ed.timetableCalls).toHaveLength(0);
    const today = await c.get('/api/dashboard/today/slots');
    expect(today.body.ok).toBe(true);
    const week = await c.get(`/api/dashboard/week/slots?start=${MONDAY}`);
    expect(week.body.data).toMatchObject({ coursesIssue: issue('unavailable') });
    expect(week.body.data.slots).toHaveLength(10);
    expect((await c.get('/api/dashboard/week/slots?start=demain')).status).toBe(400);
  });
});

describe('sans compte scolaire', () => {
  it('sans Google Calendar non plus : la connexion est toujours demandée', async () => {
    const c = await user({ school: false });
    const res = await c.get(`/api/calendar/free-slots?${range()}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('google_not_connected');
    expect((await c.get(`/api/dashboard/week/slots?start=${MONDAY}`)).body).toEqual({
      ok: false,
      error: 'google_not_connected',
    });
  });

  it('avec Google Calendar : calcul inchangé', async () => {
    const c = await user({ school: false, google: true });
    cal.busy = [{ start: `${MONDAY}T07:00:00Z`, end: `${MONDAY}T09:00:00Z` }];
    expect(await slots(c)).toEqual({ list: ['10:00-12:00', '13:00-18:00'], issue: null });
  });
});

describe('planification d’une tâche', () => {
  const schedule = (c: Client, taskId: string, start: string, end: string) =>
    c.post('/api/calendar/schedule', { taskId, start, end });

  it('refuse un créneau occupé par un cours, accepte celui d’un cours annulé', async () => {
    ed.courses = [course('08:00', '10:00'), course('10:00', '11:00', { isAnnule: true })];
    const c = await user({ google: true });
    const { task } = (await c.post('/api/tasks', { title: 'Réviser' })).body;
    const during = await schedule(c, task.id, `${MONDAY}T08:30:00Z`, `${MONDAY}T09:30:00Z`);
    expect(during.status).toBe(409);
    expect(during.body.error.code).toBe('slot_busy');
    expect(cal.created).toHaveLength(0);
    const free = await schedule(c, task.id, `${MONDAY}T09:00:00Z`, `${MONDAY}T10:00:00Z`);
    expect(free.status).toBe(201);
  });

  it('les propositions évitent les cours', async () => {
    const c = await user({ google: true });
    await c.put('/api/settings', { ...SETTINGS, excludedDays: [], lunchEnabled: false });
    await c.post('/api/tasks', { title: 'Réviser', estimatedMinutes: 60 });
    // Cours chaque jour jusqu'à 17 h : seule la dernière heure reste possible.
    ed.courses = Array.from({ length: 10 }, (_, i) => {
      const day = new Date(Date.now() + (i - 1) * 86400_000).toISOString().slice(0, 10);
      return course('00:00', '17:00', {}, day);
    });
    const { suggestions, coursesIssue } = (await c.get('/api/calendar/suggestions?days=7')).body;
    expect(coursesIssue).toBeNull();
    expect(paris.format(new Date(suggestions[0].start))).toBe('17:00');
    failWith = 522;
    await env.DB.prepare('DELETE FROM ed_cache').run();
    expect((await c.get('/api/calendar/suggestions?days=7')).body.coursesIssue).toEqual({
      reason: 'unavailable',
      school: 'ecoledirecte',
    });
  });
});

describe('cours annulé encore dans Google Agenda', () => {
  const event = (id: string, summary: string, start: string, end: string, extra: object = {}) => ({
    id,
    summary,
    start: { dateTime: `${MONDAY}T${start}:00+01:00` },
    end: { dateTime: `${MONDAY}T${end}:00+01:00` },
    ...extra,
  });
  /** freeBusy fusionne les événements : c'est ce que renvoie Google. */
  const busy = (...ranges: [string, string][]) => {
    cal.busy = ranges.map(([s, e]) => ({
      start: `${MONDAY}T${s}:00+01:00`,
      end: `${MONDAY}T${e}:00+01:00`,
    }));
  };
  const found = async (c: Client) =>
    (await c.get(`/api/calendar/cancelled-courses?${range()}`)).body.events.map(
      (e: { id: string }) => e.id,
    );
  const remove = (c: Client, eventIds: string[]) => {
    const q = new URLSearchParams(range());
    return c.post('/api/calendar/cancelled-courses/remove', {
      from: q.get('from'),
      to: q.get('to'),
      eventIds,
    });
  };

  beforeEach(() => {
    ed.courses = [course('08:00', '10:00', { isAnnule: true }), course('10:00', '11:00')];
    cal.events = [
      event('maths', 'Maths', '08:00', '10:00'),
      event('maths-10h', 'Maths', '10:00', '11:00'),
    ];
    busy(['08:00', '11:00']);
  });

  it('libère son créneau, même fusionné avec le suivant', async () => {
    const c = await user({ google: true });
    expect((await slots(c)).list).toEqual(['08:00-10:00', '11:00-12:00', '13:00-18:00']);
    const { task } = (await c.post('/api/tasks', { title: 'Réviser' })).body;
    const planned = await c.post('/api/calendar/schedule', {
      taskId: task.id,
      start: `${MONDAY}T07:00:00Z`,
      end: `${MONDAY}T08:00:00Z`,
    });
    expect(planned.status).toBe(201);
  });

  it('un autre rendez-vous au même moment occupe toujours le créneau', async () => {
    cal.events.push(
      event('dentiste', 'Dentiste', '08:00', '09:00'),
      event('rappel', 'Rappel', '09:00', '10:00', { transparency: 'transparent' }),
    );
    expect((await slots(await user({ google: true }))).list).toEqual([
      '09:00-10:00',
      '11:00-12:00',
      '13:00-18:00',
    ]);
  });

  it('un événement sur la journée entière aussi', async () => {
    cal.events.push({
      id: 'sortie',
      summary: 'Sortie',
      start: { date: MONDAY },
      end: { date: '2027-01-12' },
    });
    busy(['00:00', '23:59']);
    expect((await slots(await user({ google: true }))).list).toEqual([]);
  });

  it('ne trouve que le cours annulé, ni un rendez-vous ni une tâche de Panel', async () => {
    cal.events.push(
      event('dentiste', 'Dentiste', '08:00', '10:00'),
      event('decale', 'Maths', '08:30', '10:00'),
      event('tache', 'Réviser les maths', '08:00', '10:00', {
        extendedProperties: { private: { panelTaskId: 't1' } },
      }),
    );
    expect(await found(await user({ google: true }))).toEqual(['maths']);
  });

  it('ne supprime que les événements confirmés qui correspondent encore', async () => {
    const c = await user({ google: true });
    const res = await remove(c, ['maths', 'maths-10h', 'inconnu']);
    expect(res.body).toEqual({ removed: ['maths'] });
    expect(cal.deleted).toEqual(['maths']);
  });

  it('cours rétabli entre-temps : rien n’est supprimé', async () => {
    const c = await user({ google: true });
    expect(await found(c)).toEqual(['maths']);
    ed.courses = [course('08:00', '10:00')];
    await ageCache(HOUR);
    expect((await remove(c, ['maths'])).status).toBe(409);
    expect(cal.deleted).toEqual([]);
  });

  it('emploi du temps ancien ou absent : rien n’est proposé ni supprimé', async () => {
    const c = await user({ google: true });
    expect(await found(c)).toEqual(['maths']);
    failWith = 522;
    await ageCache(48 * HOUR);
    expect(await found(c)).toEqual([]);
    expect((await remove(c, ['maths'])).status).toBe(409);
    expect(cal.deleted).toEqual([]);
  });

  it('sans compte scolaire : rien', async () => {
    expect(await found(await user({ school: false, google: true }))).toEqual([]);
  });
});

describe('temps de trajet', () => {
  const event = (summary: string, start: string, end: string, location?: string) => ({
    id: summary,
    summary,
    location,
    start: { dateTime: `${MONDAY}T${start}:00+01:00` },
    end: { dateTime: `${MONDAY}T${end}:00+01:00` },
  });
  const setEvents = (...events: ReturnType<typeof event>[]) => {
    cal.events = events;
    cal.busy = events.map((e) => ({ start: e.start.dateTime, end: e.end.dateTime }));
  };
  const travel = async (c: Client) => {
    const { body } = await c.get(`/api/dashboard/week/travel?start=${MONDAY}`);
    expect(body.ok).toBe(true);
    return body.data.map(
      (t: { start: string; end: string }) =>
        `${paris.format(new Date(t.start))}-${paris.format(new Date(t.end))}`,
    );
  };

  it('retiré des créneaux libres et affiché, avec la durée réglée', async () => {
    setEvents(event('Piano', '15:00', '16:00', 'Conservatoire'));
    const c = await user({ school: false, google: true });
    expect((await slots(c)).list).toEqual(['08:00-12:00', '13:00-14:30', '16:30-18:00']);
    expect(await travel(c)).toEqual(['14:30-15:00', '16:00-16:30']);
    await c.put('/api/settings', { ...SETTINGS, travelMinutes: 60 });
    expect((await slots(c)).list).toEqual(['08:00-12:00', '13:00-14:00', '17:00-18:00']);
    await c.put('/api/settings', { ...SETTINGS, travelMinutes: 0 });
    expect((await slots(c)).list).toEqual(['08:00-12:00', '13:00-15:00', '16:00-18:00']);
    expect(await travel(c)).toEqual([]);
  });

  it('entre un cours et un rendez-vous ailleurs', async () => {
    setEvents(event('Dentiste', '11:00', '11:30', '12 rue des Lilas'));
    const c = await user({ google: true });
    expect((await slots(c)).list).toEqual(['10:00-10:30', '11:30-12:00', '13:00-13:30']);
    expect(await travel(c)).toEqual(['10:30-11:00', '13:30-14:00']);
  });

  it('sans lieu : l’emploi du temps n’est pas lu pour les trajets', async () => {
    setEvents(event('Appel', '11:00', '11:30'));
    const c = await user({ google: true });
    expect(await travel(c)).toEqual([]);
    expect(ed.timetableCalls).toHaveLength(0);
  });

  it('un cours annulé recopié dans Google Agenda ne demande aucun trajet', async () => {
    ed.courses = [course('10:00', '11:00', { isAnnule: true })];
    setEvents(event('Maths', '10:00', '11:00', 'Lycée Hugo'));
    const c = await user({ google: true });
    expect((await slots(c)).list).toEqual(ALL_DAY);
    expect(await travel(c)).toEqual([]);
  });
});

describe('créneaux libres avec Pronote', () => {
  const at = (h: number) => new Date(2027, 0, 11, h);
  const lesson = (from: number, to: number, extra: object = {}) => ({
    id: `C${from}`,
    startDate: at(from),
    endDate: at(to),
    canceled: false,
    exempted: false,
    teacherNames: [],
    classrooms: [],
    groupNames: [],
    subject: { name: 'ANGLAIS' },
    ...extra,
  });
  let fail: PronoteError | null;

  beforeEach(() => {
    fail = null;
    const session = {} as never;
    const login = async () => ({
      session,
      credentials: {
        url: 'https://0000000a.index-education.net/pronote',
        kind: 'student' as const,
        username: 'camille',
        token: 'jeton',
        deviceUUID: 'appareil',
      },
      displayName: 'DUPONT Camille',
      resources: [{ id: 'R1', name: 'DUPONT Camille', className: '1G3', establishment: 'Lycée' }],
    });
    setPronoteClient({
      loginPassword: login,
      loginToken: async () => {
        if (fail) throw fail;
        return login();
      },
      restore: () => session,
      save: () => ({}),
      useResource() {},
      lessons: async () => {
        if (fail) throw fail;
        return [
          lesson(8, 10),
          lesson(9, 11), // chevauche le précédent
          lesson(14, 16, { canceled: true, status: 'Prof. absent' }),
          lesson(16, 17, { subject: { name: 'PERMANENCE' } }),
          lesson(17, 18),
        ];
      },
    } as unknown as PronoteClient);
  });

  async function pronoteUser() {
    const c = await user({ school: false });
    const res = await c.post('/api/pronote/link', {
      url: 'https://0000000a.index-education.net/pronote/eleve.html',
      kind: 'student',
      identifiant: 'camille',
      password: 'secret',
    });
    expect(res.status).toBe(200);
    return c;
  }

  it('retire les cours, pas les cours annulés ni la permanence', async () => {
    expect(await slots(await pronoteUser())).toEqual({
      list: ['11:00-12:00', '13:00-17:00'],
      issue: null,
    });
  });

  it('signale une panne, puis une session expirée', async () => {
    const c = await pronoteUser();
    fail = new PronoteError('unavailable');
    expect(await slots(c)).toEqual({
      list: ALL_DAY,
      issue: { reason: 'unavailable', school: 'pronote' },
    });
    fail = new PronoteError('bad_credentials');
    await env.DB.prepare('UPDATE pronote_accounts SET session_enc = NULL').run();
    expect((await slots(c)).issue).toEqual({ reason: 'reauth', school: 'pronote' });
  });
});
