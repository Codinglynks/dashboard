import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encryptJson } from '../src/lib/crypto';
import {
  bootstrapAdmin,
  connectGoogle,
  registerUser,
  resetDb,
  type Client,
  userIdOf,
} from './helpers';
import {
  calendarHandler,
  compose,
  googleOAuthHandler,
  installFetchMock,
  newCalendarState,
  newGoogleState,
  type CalendarMockState,
  type GoogleMockState,
} from './mocks';

let google: GoogleMockState;
let cal: CalendarMockState;
let mock: ReturnType<typeof installFetchMock>;

beforeEach(async () => {
  await resetDb();
  google = newGoogleState();
  cal = newCalendarState();
  mock = installFetchMock(compose(googleOAuthHandler(google), calendarHandler(cal)));
});
afterEach(() => mock.restore());

const hoursFromNow = (h: number) => {
  const d = new Date(Date.now() + h * 3600_000);
  d.setUTCMinutes(0, 0, 0);
  return d;
};

async function newTask(c: Client, body: Record<string, unknown>) {
  const res = await c.post('/api/tasks', { title: 'Tâche', ...body });
  expect(res.status).toBe(201);
  return res.body.task as { id: string };
}

describe('CRUD des tâches', () => {
  it('lie une tâche à un devoir École Directe et efface le lien', async () => {
    const c = await bootstrapAdmin('admin');
    const res = await c.post('/api/tasks', {
      title: 'Réviser le contrôle',
      linkedRef: '501:77',
      linkedDate: '2099-12-03',
      linkedSubject: 'MATHEMATIQUES',
    });
    expect(res.status).toBe(201);
    expect(res.body.task).toMatchObject({
      source: 'manual',
      linkedRef: '501:77',
      linkedDate: '2099-12-03',
      linkedSubject: 'MATHEMATIQUES',
      completedAt: null,
    });
    const done = await c.patch(`/api/tasks/${res.body.task.id}`, { status: 'done' });
    expect(done.body.task.completedAt).not.toBeNull();
    expect(done.body.task.linkedRef).toBe('501:77');
    const unlinked = await c.patch(`/api/tasks/${res.body.task.id}`, { linkedRef: null });
    expect(unlinked.body.task).toMatchObject({
      linkedRef: null,
      linkedDate: null,
      linkedSubject: null,
    });
    expect((await c.post('/api/tasks', { title: 'x', linkedRef: 'pas-un-devoir' })).status).toBe(
      400,
    );
  });

  it('crée, liste (priorité puis échéance), modifie et supprime', async () => {
    const c = await bootstrapAdmin('admin');
    await newTask(c, { title: 'Normale', dueAt: '2099-01-01T10:00:00Z' });
    const urgent = await newTask(c, { title: 'Urgente', priority: 'urgent', estimatedMinutes: 45 });
    await newTask(c, { title: 'Basse', priority: 'low' });

    const list = await c.get('/api/tasks?status=open');
    expect(list.body.tasks.map((t: any) => t.title)).toEqual(['Urgente', 'Normale', 'Basse']);
    expect(list.body.tasks[0]).toMatchObject({
      source: 'manual',
      status: 'todo',
      estimatedMinutes: 45,
    });

    const done = await c.patch(`/api/tasks/${urgent.id}`, { status: 'done' });
    expect(done.status).toBe(200);
    expect(done.body.task.status).toBe('done');
    expect((await c.get('/api/tasks?status=open')).body.tasks).toHaveLength(2);
    expect((await c.get('/api/tasks?status=done')).body.tasks).toHaveLength(1);

    expect((await c.del(`/api/tasks/${urgent.id}`)).status).toBe(200);
    expect((await c.get(`/api/tasks/${urgent.id}`)).status).toBe(404);
  });

  it('valide les entrées', async () => {
    const c = await bootstrapAdmin('admin');
    expect((await c.post('/api/tasks', { title: '' })).status).toBe(400);
    expect((await c.post('/api/tasks', { title: 'x', priority: 'énorme' })).status).toBe(400);
    expect((await c.post('/api/tasks', { title: 'x', dueAt: 'demain' })).status).toBe(400);
    expect((await c.post('/api/tasks', { title: 'x', estimatedMinutes: 1 })).status).toBe(400);
  });
});

describe('réglages de temps libre', () => {
  it('a des valeurs par défaut Europe/Paris et se met à jour', async () => {
    const c = await bootstrapAdmin('admin');
    const def = await c.get('/api/settings');
    expect(def.body).toMatchObject({
      timezone: 'Europe/Paris',
      dayStart: '08:00',
      minSlotMinutes: 30,
      travelMinutes: 30,
    });
    const put = await c.put('/api/settings', {
      timezone: 'America/New_York',
      dayStart: '09:00',
      dayEnd: '17:00',
      breaks: [],
      excludedDays: [0, 6],
      minSlotMinutes: 45,
      travelMinutes: 20,
    });
    expect(put.status).toBe(200);
    expect((await c.get('/api/settings')).body.travelMinutes).toBe(20);
    expect((await c.put('/api/settings', { ...put.body, travelMinutes: -5 })).status).toBe(400);
    expect((await c.get('/api/settings')).body.excludedDays).toEqual([0, 6]);
    const bad = await c.put('/api/settings', { ...put.body, timezone: 'Mars/Olympus' });
    expect(bad.status).toBe(400);
    const badRange = await c.put('/api/settings', {
      ...put.body,
      dayStart: '18:00',
      dayEnd: '09:00',
    });
    expect(badRange.status).toBe(400);
  });
});

describe('planification Google Calendar', () => {
  it('exige la connexion Google Calendar', async () => {
    const c = await bootstrapAdmin('admin');
    const res = await c.get('/api/calendar/suggestions');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('google_not_connected');
  });

  it('propose des créneaux SANS rien créer dans l’agenda', async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'calendar');
    const urgent = await newTask(c, { title: 'Urgente', priority: 'urgent', estimatedMinutes: 60 });
    const normal = await newTask(c, { title: 'Normale', estimatedMinutes: 30 });
    const res = await c.get('/api/calendar/suggestions?days=7');
    expect(res.status).toBe(200);
    expect(res.body.suggestions).toHaveLength(2);
    expect(res.body.suggestions[0].taskId).toBe(urgent.id);
    expect(res.body.suggestions[1].taskId).toBe(normal.id);
    expect(
      Date.parse(res.body.suggestions[0].end) - Date.parse(res.body.suggestions[0].start),
    ).toBe(3600_000);
    // Aucun événement créé, aucune tâche modifiée.
    expect(cal.created).toHaveLength(0);
    expect(
      mock.calls.filter((x) => x.method === 'POST' && x.url.pathname.endsWith('/events')),
    ).toHaveLength(0);
    const row = await env.DB.prepare('SELECT calendar_event_id FROM tasks WHERE id = ?')
      .bind(urgent.id)
      .first<any>();
    expect(row.calendar_event_id).toBeNull();
  });

  it('évite les plages occupées dans les créneaux libres', async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'calendar');
    const from = hoursFromNow(1);
    const to = new Date(from.getTime() + 5 * 86400_000);
    const all = await c.get(
      `/api/calendar/free-slots?from=${from.toISOString()}&to=${to.toISOString()}`,
    );
    expect(all.body.slots.length).toBeGreaterThan(0);
    const target = all.body.slots[0];
    cal.busy = [{ start: target.start, end: target.end }];
    const filtered = await c.get(
      `/api/calendar/free-slots?from=${from.toISOString()}&to=${to.toISOString()}`,
    );
    const overlaps = filtered.body.slots.some(
      (s: any) =>
        Date.parse(s.start) < Date.parse(target.end) &&
        Date.parse(s.end) > Date.parse(target.start),
    );
    expect(overlaps).toBe(false);
  });

  it('crée l’événement uniquement sur action explicite, puis le supprime', async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'calendar');
    const task = await newTask(c, { title: 'Réviser maths', description: 'Chapitre 3' });
    const start = hoursFromNow(48);
    const end = new Date(start.getTime() + 3600_000);

    const res = await c.post('/api/calendar/schedule', {
      taskId: task.id,
      start: start.toISOString(),
      end: end.toISOString(),
    });
    expect(res.status).toBe(201);
    expect(cal.created).toHaveLength(1);
    expect(cal.created[0]).toMatchObject({
      summary: 'Réviser maths',
      description: 'Chapitre 3',
      extendedProperties: { private: { panelTaskId: task.id } },
    });
    expect(cal.created[0].start.timeZone).toBe('Europe/Paris');
    expect(res.body.task.calendarEventId).toBe('evt-1');

    // Déjà planifiée.
    const again = await c.post('/api/calendar/schedule', {
      taskId: task.id,
      start: start.toISOString(),
      end: end.toISOString(),
    });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('already_scheduled');

    // Les tâches planifiées ne sont plus proposées.
    expect((await c.get('/api/calendar/suggestions')).body.suggestions).toEqual([]);

    expect((await c.del(`/api/calendar/schedule/${task.id}`)).status).toBe(200);
    expect(cal.deleted).toEqual(['evt-1']);
    expect((await c.get(`/api/tasks/${task.id}`)).body.task.calendarEventId).toBeNull();
  });

  it('déplace un événement et aligne la tâche liée', async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'calendar');
    const task = await newTask(c, {});
    const start = hoursFromNow(48);
    const end = new Date(start.getTime() + 3600_000);
    await c.post('/api/calendar/schedule', {
      taskId: task.id,
      start: start.toISOString(),
      end: end.toISOString(),
    });
    const newStart = hoursFromNow(72);
    const newEnd = new Date(newStart.getTime() + 1800_000);
    const res = await c.patch('/api/calendar/events/evt-1', {
      start: newStart.toISOString(),
      end: newEnd.toISOString(),
    });
    expect(res.status).toBe(200);
    expect(cal.moved).toHaveLength(1);
    expect(cal.moved[0]!.id).toBe('evt-1');
    const moved = (await c.get(`/api/tasks/${task.id}`)).body.task;
    expect(moved.scheduledStart).toBe(newStart.toISOString());
    expect(moved.scheduledEnd).toBe(newEnd.toISOString());
    const bad = await c.patch('/api/calendar/events/evt-1', {
      start: newEnd.toISOString(),
      end: newStart.toISOString(),
    });
    expect(bad.status).toBe(400);
  });

  it('refuse un créneau devenu occupé, passé ou invalide', async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'calendar');
    const task = await newTask(c, {});
    const start = hoursFromNow(30);
    const end = new Date(start.getTime() + 3600_000);
    cal.busy = [{ start: start.toISOString(), end: end.toISOString() }];
    const busy = await c.post('/api/calendar/schedule', {
      taskId: task.id,
      start: start.toISOString(),
      end: end.toISOString(),
    });
    expect(busy.status).toBe(409);
    expect(busy.body.error.code).toBe('slot_busy');
    expect(cal.created).toHaveLength(0);

    const past = await c.post('/api/calendar/schedule', {
      taskId: task.id,
      start: hoursFromNow(-5).toISOString(),
      end: hoursFromNow(-4).toISOString(),
    });
    expect(past.status).toBe(400);
    const inverted = await c.post('/api/calendar/schedule', {
      taskId: task.id,
      start: end.toISOString(),
      end: start.toISOString(),
    });
    expect(inverted.status).toBe(400);
  });

  it('liste les événements du jour', async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'calendar');
    cal.events = [
      {
        id: 'e1',
        summary: 'Cours',
        start: { dateTime: '2099-01-01T08:00:00+01:00' },
        end: { dateTime: '2099-01-01T09:00:00+01:00' },
      },
      { id: 'e2', summary: 'Férié', start: { date: '2099-01-01' }, end: { date: '2099-01-02' } },
      {
        id: 'e3',
        status: 'cancelled',
        summary: 'Annulé',
        start: { dateTime: '2099-01-01T10:00:00Z' },
        end: { dateTime: '2099-01-01T11:00:00Z' },
      },
    ];
    const res = await c.get(
      '/api/calendar/events?from=2099-01-01T00:00:00Z&to=2099-01-02T00:00:00Z',
    );
    expect(res.body.events.map((e: any) => [e.title, e.allDay])).toEqual([
      ['Cours', false],
      ['Férié', true],
    ]);
  });
});

describe('isolation entre utilisateurs', () => {
  it("un utilisateur ne voit, ne modifie, ne supprime ni ne planifie les tâches d'un autre", async () => {
    const alice = await bootstrapAdmin('alice');
    const bob = await registerUser('bob', '198.51.100.201');
    await connectGoogle(alice, 'calendar');
    const secret = await newTask(alice, { title: 'Secret d’Alice' });
    await newTask(bob, { title: 'Tâche de Bob' });

    const bobList = await bob.get('/api/tasks');
    expect(bobList.body.tasks.map((t: any) => t.title)).toEqual(['Tâche de Bob']);
    expect(JSON.stringify(bobList.body)).not.toContain('Secret');

    expect((await bob.get(`/api/tasks/${secret.id}`)).status).toBe(404);
    expect((await bob.patch(`/api/tasks/${secret.id}`, { title: 'piraté' })).status).toBe(404);
    expect((await bob.del(`/api/tasks/${secret.id}`)).status).toBe(404);
    const start = hoursFromNow(48);
    const sched = await bob.post('/api/calendar/schedule', {
      taskId: secret.id,
      start: start.toISOString(),
      end: new Date(start.getTime() + 3600_000).toISOString(),
    });
    expect(sched.status).toBe(404);
    expect((await bob.del(`/api/calendar/schedule/${secret.id}`)).status).toBe(404);

    const intact = await alice.get(`/api/tasks/${secret.id}`);
    expect(intact.body.task.title).toBe('Secret d’Alice');
  });

  it('isole réglages, Google, École Directe et notes', async () => {
    const alice = await bootstrapAdmin('alice');
    const bob = await registerUser('bob', '198.51.100.202');
    await connectGoogle(alice, 'calendar');
    await alice.put('/api/settings', {
      timezone: 'Asia/Tokyo',
      dayStart: '10:00',
      dayEnd: '16:00',
      breaks: [],
      excludedDays: [],
      minSlotMinutes: 60,
    });
    await env.DB.prepare(
      "INSERT INTO ed_grades (user_id, ref, student_id, data_enc, updated_at) SELECT id, 'x', '1', ?, '2026-01-01' FROM users WHERE display_name = 'alice'",
    )
      .bind(await encryptJson(env, `ed-grade:${await userIdOf('alice')}`, { subject: 'SECRET' }))
      .run();

    expect((await bob.get('/api/settings')).body.timezone).toBe('Europe/Paris');
    expect((await bob.get('/api/google/status')).body.linked).toBe(false);
    expect((await bob.get('/api/ecoledirecte/status')).body.linked).toBe(false);
    expect((await bob.get('/api/ecoledirecte/grades')).body.grades).toEqual([]);
    // Bob n'a pas de Google : il ne peut pas utiliser le calendrier d'Alice.
    expect((await bob.get('/api/calendar/events')).status).toBe(409);
  });

  it("un utilisateur ne peut pas détacher l'identité d'un autre", async () => {
    const alice = await bootstrapAdmin('alice');
    const bob = await registerUser('bob', '198.51.100.203');
    const aliceId = (await alice.get('/api/account')).body.identities[0].id;
    const res = await bob.del(`/api/account/identities/${aliceId}`);
    expect(res.status).toBe(404);
    expect((await alice.get('/api/account')).body.identities).toHaveLength(1);
  });

  it('un utilisateur non connecté est refusé partout', async () => {
    const { Client } = await import('./helpers');
    const anon = new Client('198.51.100.204');
    for (const path of [
      '/api/tasks',
      '/api/settings',
      '/api/calendar/events',
      '/api/google/status',
      '/api/ecoledirecte/status',
      '/api/account',
    ]) {
      expect((await anon.get(path)).status).toBe(401);
    }
  });
});
