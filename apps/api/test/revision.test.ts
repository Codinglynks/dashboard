import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RevisionAvailability, RevisionPlan, Task } from '@panel/shared';
import { bootstrapAdmin, type Client, connectGoogle, registerUser, resetDb } from './helpers';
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
} from './mocks';

/** Plans de révision dans Panel (routes/revision.ts). École Directe et Google sont simulés. */

/** Lundi 4 janvier 2027, 7 h à Paris. */
const NOW = '2027-01-04T06:00:00Z';
const EXAM = { homeworkRef: '4242:9103', subject: 'PHYSIQUE-CHIMIE', examDate: '2027-01-12' };

let cal: CalendarMockState;
let ed: EdMockState;
let mock: ReturnType<typeof installFetchMock>;
let courses: { start_date: string; end_date: string; matiere: string; isAnnule: boolean }[];
let edStatus: number;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date'] });
  await resetDb();
  cal = newCalendarState();
  ed = newEdState();
  courses = [];
  edStatus = 200;
  mock = installFetchMock(
    compose(
      (call) => {
        if (!/emploidutemps\.awp$/i.test(call.url.pathname) || !ed.tokenValid) return undefined;
        if (edStatus !== 200) return new Response('', { status: edStatus });
        const { dateDebut, dateFin } = JSON.parse(new URLSearchParams(call.body).get('data')!);
        const data = courses.filter(
          (c) => c.start_date >= dateDebut && c.start_date <= `${dateFin} 23:59`,
        );
        return json({ code: 200, token: 'token-2', data });
      },
      edHandler(ed),
      googleOAuthHandler(newGoogleState()),
      calendarHandler(cal),
    ),
  );
});
afterEach(() => {
  mock.restore();
  vi.useRealTimers();
});

const course = (day: string, from: string, to: string, matiere = 'MATHEMATIQUES') => ({
  start_date: `${day} ${from}`,
  end_date: `${day} ${to}`,
  matiere,
  typeCours: 'COURS',
  isAnnule: false,
});

/** Heure d'hiver à Paris : UTC + 1. */
const at = (day: string, time: string) => new Date(`${day}T${time}:00+01:00`).toISOString();
const session = (day: string, time: string, minutes = 45) => ({ start: at(day, time), minutes });
const SESSIONS = [
  session('2027-01-05', '17:30'),
  session('2027-01-09', '10:00'),
  session('2027-01-11', '17:30'),
];

async function edAccount(): Promise<Client> {
  const c = await bootstrapAdmin('admin');
  const res = await c.post('/api/ecoledirecte/link', {
    identifiant: ed.identifiant,
    password: ed.password,
  });
  expect(res.status).toBe(200);
  return c;
}

const create = (c: Client, body: Record<string, unknown> = {}) =>
  c.post('/api/revision/plans', { ...EXAM, sessions: SESSIONS, ...body });
const availability = (c: Client, query = '') =>
  c.get<RevisionAvailability>(`/api/revision/availability?examDate=${EXAM.examDate}${query}`);
const list = async (c: Client) =>
  (await c.get<{ tasks: Task[]; revisionPlans: RevisionPlan[] }>('/api/tasks')).body;
const starts = (tasks: Task[]) => tasks.map((t) => t.scheduledStart).sort();

describe('temps disponible avant un contrôle', () => {
  it('retire les cours et les événements, et dit ce qui occupe chaque heure', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    courses = [course('2027-01-05', '08:00', '17:00')];
    cal.events = [
      {
        id: 'dentiste',
        summary: 'Dentiste',
        start: { dateTime: at('2027-01-05', '17:30') },
        end: { dateTime: at('2027-01-05', '18:00') },
      },
      { id: 'pont', summary: 'Voyage', start: { date: '2027-01-08' }, end: { date: '2027-01-10' } },
    ];
    const { status, body } = await availability(c);
    expect(status).toBe(200);
    expect(body.busy).toEqual([
      {
        start: at('2027-01-05', '08:00'),
        end: at('2027-01-05', '17:00'),
        kind: 'course',
        label: 'MATHEMATIQUES',
      },
      {
        start: at('2027-01-05', '17:30'),
        end: at('2027-01-05', '18:00'),
        kind: 'event',
        label: 'Dentiste',
      },
      {
        start: at('2027-01-08', '00:00'),
        end: at('2027-01-10', '00:00'),
        kind: 'event',
        label: 'Voyage',
      },
    ]);
    const days = body.slots.map((s) => s.start.slice(0, 10));
    expect(body.slots.filter((s) => s.start.startsWith('2027-01-05'))).toEqual([
      { start: at('2027-01-05', '17:00'), end: at('2027-01-05', '17:30') },
      { start: at('2027-01-05', '18:00'), end: at('2027-01-05', '19:00') },
    ]);
    expect(days).not.toContain('2027-01-08');
    expect(days).not.toContain('2027-01-09');
    // Jamais le jour du contrôle.
    expect(days).not.toContain(EXAM.examDate);
  });

  it('ignore un événement refusé, annulé ou marqué « disponible »', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    const times = {
      start: { dateTime: at('2027-01-05', '10:00') },
      end: { dateTime: at('2027-01-05', '11:00') },
    };
    cal.events = [
      { id: 'a', summary: 'Annulé', status: 'cancelled', ...times },
      { id: 'b', summary: 'Disponible', transparency: 'transparent', ...times },
      {
        id: 'c',
        summary: 'Refusé',
        attendees: [{ self: true, responseStatus: 'declined' }],
        ...times,
      },
    ];
    expect((await availability(c)).body.busy).toEqual([]);
  });

  it('se limite aux 14 jours avant le contrôle', async () => {
    const c = await edAccount();
    const res = await c.get<RevisionAvailability>('/api/revision/availability?examDate=2027-02-20');
    expect(res.body.slots[0]!.start).toBe(at('2027-02-06', '08:00'));
  });

  it('contrôle aujourd’hui ou passé : aucun créneau, aucune lecture', async () => {
    const c = await edAccount();
    const before = mock.calls.length;
    for (const date of ['2027-01-04', '2026-12-01']) {
      const res = await c.get(`/api/revision/availability?examDate=${date}`);
      expect(res.body).toMatchObject({ slots: [], busy: [] });
    }
    expect(mock.calls.length).toBe(before);
  });

  it('emploi du temps illisible sans copie : erreur, pas de proposition', async () => {
    const c = await edAccount();
    edStatus = 503;
    const res = await availability(c);
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ error: { code: 'timetable_unavailable' } });
  });

  it('copie ancienne : proposition avec un avertissement ; copie incomplète : erreur', async () => {
    const c = await edAccount();
    courses = [course('2027-01-05', '08:00', '17:00')];
    expect((await availability(c)).body.coursesIssue).toBeNull();
    edStatus = 503;
    await env.DB.prepare('UPDATE ed_cache SET fetched_at = fetched_at - ?')
      .bind(3 * 86400_000)
      .run();
    const { body } = await availability(c);
    expect(body.coursesIssue).toMatchObject({ reason: 'outdated', school: 'ecoledirecte' });
    expect(body.busy).toMatchObject([{ kind: 'course', label: 'MATHEMATIQUES' }]);
    // Contrôle plus lointain : une des semaines n'a jamais été lue.
    const later = await c.get('/api/revision/availability?examDate=2027-01-20');
    expect(later.body).toMatchObject({ error: { code: 'timetable_unavailable' } });
  });

  it('un cours annulé libère son heure, même recopié dans Google Agenda', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    courses = [{ ...course('2027-01-05', '08:00', '19:00'), isAnnule: true }];
    cal.events = [
      {
        id: 'copie',
        summary: 'Mathématiques',
        start: { dateTime: at('2027-01-05', '08:00') },
        end: { dateTime: at('2027-01-05', '19:00') },
      },
    ];
    expect((await availability(c)).body.busy).toEqual([]);
    const sessions = [session('2027-01-05', '17:30')];
    expect((await create(c, { sessions })).status).toBe(201);
  });

  it('ne propose rien pendant un trajet, sans interdire d’y placer une séance', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    cal.events = [
      {
        id: 'basket',
        summary: 'Basket',
        location: 'Gymnase',
        start: { dateTime: at('2027-01-05', '17:00') },
        end: { dateTime: at('2027-01-05', '18:00') },
      },
    ];
    const { body } = await availability(c);
    const day = body.slots.filter((s) => s.start.startsWith('2027-01-05'));
    expect(day.map((s) => s.end)).toContain(at('2027-01-05', '16:30'));
    expect(day.map((s) => s.start)).toContain(at('2027-01-05', '18:30'));
    expect(body.busy).toMatchObject([{ kind: 'event', label: 'Basket' }]);
    const sessions = [session('2027-01-05', '16:15')];
    expect((await create(c, { sessions })).status).toBe(201);
  });

  it('Google en panne : erreur, ou calcul sans Google à la demande', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    cal.fail = () => 500;
    expect((await availability(c)).body).toMatchObject({ error: { code: 'google_error' } });
    const res = await availability(c, '&google=0');
    expect(res.status).toBe(200);
    expect(res.body.slots.length).toBeGreaterThan(0);
  });

  it('refuse une date invalide et un visiteur non connecté', async () => {
    const c = await edAccount();
    expect((await c.get('/api/revision/availability?examDate=demain')).status).toBe(400);
    const { Client: Visitor } = await import('./helpers');
    expect((await availability(new Visitor())).status).toBe(401);
  });
});

describe('création d’un plan', () => {
  it('enregistre les séances comme des tâches liées au contrôle', async () => {
    const c = await edAccount();
    const res = await create(c);
    expect(res.status).toBe(201);
    expect(res.body.created).toBe(true);
    expect(res.body.plan).toEqual({
      id: expect.any(String),
      ...EXAM,
      dismissedChange: null,
    });
    const { tasks, revisionPlans } = await list(c);
    expect(revisionPlans).toEqual([res.body.plan]);
    expect(starts(tasks)).toEqual(SESSIONS.map((s) => s.start));
    expect(tasks.find((t) => t.scheduledStart === SESSIONS[0]!.start)).toMatchObject({
      title: 'Réviser : PHYSIQUE-CHIMIE',
      estimatedMinutes: 45,
      scheduledEnd: at('2027-01-05', '18:15'),
      dueAt: at('2027-01-05', '23:59'),
      status: 'todo',
      linkedRef: EXAM.homeworkRef,
      linkedDate: EXAM.examDate,
      linkedSubject: EXAM.subject,
      planId: res.body.plan.id,
      calendarEventId: null,
    });
  });

  it('une seconde demande renvoie le même plan, sans doublon', async () => {
    const c = await edAccount();
    const first = await create(c);
    const again = await create(c, { sessions: [session('2027-01-06', '10:00')] });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ created: false, plan: first.body.plan });
    expect(again.body.tasks).toHaveLength(3);
    expect((await list(c)).tasks).toHaveLength(3);
  });

  it('deux envois simultanés ne créent qu’un plan', async () => {
    const c = await edAccount();
    await c.refreshCsrf();
    const results = await Promise.all([create(c), create(c), create(c)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    expect(new Set(results.map((r) => r.body.plan.id)).size).toBe(1);
    const { tasks, revisionPlans } = await list(c);
    expect(revisionPlans).toHaveLength(1);
    expect(tasks).toHaveLength(3);
  });

  it('refuse chaque séance qui tombe pendant un cours, un événement ou une autre séance', async () => {
    const c = await edAccount();
    await connectGoogle(c, 'calendar');
    courses = [course('2027-01-05', '17:00', '18:00', 'ANGLAIS')];
    cal.events = [
      {
        id: 'x',
        summary: 'Judo',
        start: { dateTime: at('2027-01-09', '10:30') },
        end: { dateTime: at('2027-01-09', '12:00') },
      },
    ];
    const res = await create(c, {
      sessions: [
        ...SESSIONS,
        session('2027-01-11', '18:00'),
        session('2027-01-12', '08:00'),
        session('2027-01-06', '18:00'),
      ],
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'slot_busy' });
    expect(res.body.error.issues).toEqual([
      { path: 'sessions.2', message: 'Une autre séance du plan est à cette heure.' },
      { path: 'sessions.3', message: 'Une autre séance du plan est à cette heure.' },
      { path: 'sessions.4', message: 'Choisissez un jour avant le contrôle.' },
    ]);
    const busy = await create(c);
    expect(busy.body.error.issues).toEqual([
      { path: 'sessions.0', message: 'Vous avez cours à cette heure : ANGLAIS.' },
      { path: 'sessions.1', message: 'Déjà pris dans votre agenda : Judo.' },
    ]);
    expect(await list(c)).toMatchObject({ tasks: [], revisionPlans: [] });
  });

  it('un second plan évite les séances du premier, même sans Google', async () => {
    const c = await edAccount();
    await create(c);
    const other = { homeworkRef: '4242:9200', subject: 'ANGLAIS' };
    const res = await create(c, other);
    expect(res.status).toBe(409);
    expect(res.body.error.issues).toHaveLength(3);
    expect(res.body.error.message).toBe('Déjà pris dans votre agenda : Réviser : PHYSIQUE-CHIMIE.');
    const slots = await c.get(
      `/api/calendar/free-slots?from=${at('2027-01-05', '17:00')}&to=${at('2027-01-05', '19:00')}`,
    );
    expect(slots.body.slots).toEqual([
      { start: at('2027-01-05', '17:00'), end: at('2027-01-05', '17:30') },
      { start: at('2027-01-05', '18:15'), end: at('2027-01-05', '19:00') },
    ]);
  });

  it('refuse un plan vide, trop long ou des durées hors limites', async () => {
    const c = await edAccount();
    const many = Array.from({ length: 7 }, (_, i) => session('2027-01-06', `1${i}:00`, 15));
    for (const sessions of [
      [],
      many,
      [session('2027-01-05', '10:00', 10)],
      [session('2027-01-05', '10:00', 200)],
    ]) {
      expect((await create(c, { sessions })).status).toBe(400);
    }
    expect((await create(c, { homeworkRef: 'n’importe quoi' })).status).toBe(400);
  });

  it('fonctionne avec un contrôle Pronote et sans compte scolaire joignable', async () => {
    const c = await bootstrapAdmin('admin');
    const res = await create(c, { homeworkRef: 'pronote:12:34' });
    expect(res.status).toBe(201);
    expect(res.body.plan.homeworkRef).toBe('pronote:12:34');
  });

  it('un seul contrôle a un plan par compte, mais deux comptes peuvent avoir le même contrôle', async () => {
    const alice = await edAccount();
    const bob = await registerUser('bob');
    const plan = (await create(alice)).body.plan;
    expect((await create(bob)).status).toBe(201);
    const ofBob = await list(bob);
    expect(ofBob.tasks).toHaveLength(3);
    // Le plan d'un autre compte n'est ni lisible, ni modifiable, ni supprimable.
    expect((await bob.del(`/api/revision/plans/${plan.id}`)).status).toBe(404);
    expect(
      (await bob.put(`/api/revision/plans/${plan.id}`, { ...EXAM, sessions: SESSIONS })).status,
    ).toBe(404);
    expect(
      (await bob.patch(`/api/revision/plans/${plan.id}`, { dismissedChange: 'cancelled' })).status,
    ).toBe(404);
    const task = (await list(alice)).tasks[0]!;
    expect(
      (await bob.patch(`/api/revision/sessions/${task.id}`, session('2027-01-06', '10:00'))).status,
    ).toBe(404);
    expect((await list(alice)).tasks).toHaveLength(3);
  });
});

describe('suivi d’un plan', () => {
  async function planned() {
    const c = await edAccount();
    const { body } = await create(c);
    return { c, plan: body.plan as RevisionPlan, tasks: body.tasks as Task[] };
  }
  const update = (c: Client, plan: RevisionPlan, body: Record<string, unknown>) =>
    c.put(`/api/revision/plans/${plan.id}`, { ...EXAM, ...body });
  const keep = (t: Task) => ({ id: t.id, start: t.scheduledStart!, minutes: t.estimatedMinutes! });

  it('déplace une séance libre, et refuse une heure prise', async () => {
    courses = [course('2027-01-06', '10:00', '11:00')];
    const { c, tasks } = await planned();
    const url = `/api/revision/sessions/${tasks[0]!.id}`;
    const refused = await c.patch(url, session('2027-01-06', '10:30'));
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toBe('Vous avez cours à cette heure : MATHEMATIQUES.');
    // Sa propre heure ne la bloque pas.
    const moved = await c.patch(url, session('2027-01-05', '17:45', 60));
    expect(moved.body.task).toMatchObject({
      scheduledStart: at('2027-01-05', '17:45'),
      scheduledEnd: at('2027-01-05', '18:45'),
      estimatedMinutes: 60,
    });
    expect((await c.patch(url, session('2027-01-09', '10:00'))).status).toBe(409);
    expect((await c.patch('/api/revision/sessions/inconnue', SESSIONS[0])).status).toBe(404);
  });

  it('modifie le plan : ajoute, déplace et retire d’un bloc', async () => {
    const { c, plan, tasks } = await planned();
    const res = await update(c, plan, {
      sessions: [
        keep(tasks[0]!),
        { ...keep(tasks[1]!), start: at('2027-01-08', '18:00') },
        session('2027-01-10', '10:00', 30),
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.tasks.map((t: Task) => [t.scheduledStart, t.estimatedMinutes])).toEqual([
      [at('2027-01-05', '17:30'), 45],
      [at('2027-01-08', '18:00'), 45],
      [at('2027-01-10', '10:00'), 30],
    ]);
    expect(res.body.tasks.map((t: Task) => t.id)).toContain(tasks[1]!.id);
    expect(res.body.tasks.map((t: Task) => t.id)).not.toContain(tasks[2]!.id);
  });

  it('garde les séances faites et revérifie seulement les heures changées', async () => {
    const { c, plan, tasks } = await planned();
    await c.patch(`/api/tasks/${tasks[0]!.id}`, { status: 'done' });
    // Cours ajouté après la validation, sur une séance laissée en place ; la copie de l'emploi du temps a expiré.
    courses = [course('2027-01-09', '10:00', '11:00')];
    vi.setSystemTime(Date.parse(NOW) + 2 * 3600_000);
    const moved = await update(c, plan, {
      sessions: [{ ...keep(tasks[1]!), start: at('2027-01-09', '10:15') }],
    });
    expect(moved.body.error).toMatchObject({ code: 'slot_busy' });
    const res = await update(c, plan, { sessions: [keep(tasks[1]!)] });
    expect(res.status).toBe(200);
    expect(res.body.tasks.map((t: Task) => t.status)).toEqual(['done', 'todo']);
    // Une séance faite ou inconnue ne peut pas être déplacée par la fenêtre du plan.
    const stale = await update(c, plan, { sessions: [keep(tasks[0]!)] });
    expect(stale.body.error).toMatchObject({ code: 'session_changed' });
  });

  it('suit un contrôle déplacé : date, séances et tâches liées', async () => {
    const { c, plan, tasks } = await planned();
    const refused = await c.put(`/api/revision/plans/${plan.id}`, {
      ...EXAM,
      examDate: '2027-01-10',
      sessions: tasks.map(keep),
    });
    expect(refused.body.error.issues).toEqual([
      { path: 'sessions.2', message: 'Choisissez un jour avant le contrôle.' },
    ]);
    const res = await c.put(`/api/revision/plans/${plan.id}`, {
      homeworkRef: '4242:9999',
      subject: EXAM.subject,
      examDate: '2027-01-20',
      sessions: tasks.map(keep),
    });
    expect(res.body.plan).toMatchObject({ homeworkRef: '4242:9999', examDate: '2027-01-20' });
    for (const t of (await list(c)).tasks) {
      expect(t).toMatchObject({ linkedRef: '4242:9999', linkedDate: '2027-01-20' });
    }
  });

  it('garde le plan tel quel malgré un contrôle déplacé ou annulé, jusqu’au prochain changement', async () => {
    const { c, plan, tasks } = await planned();
    expect(plan.dismissedChange).toBeNull();
    const url = `/api/revision/plans/${plan.id}`;
    const kept = await c.patch(url, { dismissedChange: 'cancelled' });
    expect(kept.body.plan).toEqual({ ...plan, dismissedChange: 'cancelled' });
    expect((await list(c)).tasks).toHaveLength(tasks.length);
    // Modifier les séances ne fait pas revenir le signal ; suivre un autre contrôle, si.
    const same = await update(c, plan, { sessions: tasks.map(keep) });
    expect(same.body.plan.dismissedChange).toBe('cancelled');
    const moved = await c.put(url, { ...EXAM, examDate: '2027-01-14', sessions: tasks.map(keep) });
    expect(moved.body.plan.dismissedChange).toBeNull();

    expect((await c.patch(url, { dismissedChange: '' })).status).toBe(400);
    expect((await c.patch('/api/revision/plans/inconnu', { dismissedChange: 'x' })).status).toBe(
      404,
    );
  });

  it('ne rattache pas un plan à un contrôle qui en a déjà un', async () => {
    const { c, plan } = await planned();
    await create(c, { homeworkRef: '4242:9200', sessions: [session('2027-01-06', '10:00')] });
    const res = await c.put(`/api/revision/plans/${plan.id}`, {
      ...EXAM,
      homeworkRef: '4242:9200',
      sessions: [],
    });
    expect(res.body.error).toMatchObject({ code: 'plan_exists' });
  });

  it('supprime tout le plan sans toucher aux autres tâches', async () => {
    const { c, plan } = await planned();
    await c.post('/api/tasks', { title: 'Autre tâche' });
    expect((await c.del(`/api/revision/plans/${plan.id}`)).status).toBe(200);
    const after = await list(c);
    expect(after.tasks.map((t) => t.title)).toEqual(['Autre tâche']);
    expect(after.revisionPlans).toEqual([]);
    // Un nouveau plan peut être demandé ensuite.
    expect((await create(c)).status).toBe(201);
  });

  it('la dernière séance supprimée emporte le plan', async () => {
    const { c, tasks } = await planned();
    for (const [i, t] of tasks.entries()) {
      expect((await list(c)).revisionPlans).toHaveLength(1);
      expect((await c.del(`/api/tasks/${t.id}`)).status).toBe(200);
      expect((await list(c)).tasks).toHaveLength(tasks.length - i - 1);
    }
    expect((await list(c)).revisionPlans).toEqual([]);
  });

  it('une séance ne se replanifie pas comme une tâche, et garde son contrôle', async () => {
    const { c, tasks } = await planned();
    await connectGoogle(c, 'calendar');
    const id = tasks[0]!.id;
    const end = at('2027-01-06', '10:45');
    const body = { taskId: id, start: at('2027-01-06', '10:00'), end };
    expect((await c.post('/api/calendar/schedule', body)).body.error.code).toBe('revision_session');
    expect((await c.del(`/api/calendar/schedule/${id}`)).body.error.code).toBe('revision_session');
    await c.patch(`/api/tasks/${id}`, { linkedRef: null, dueAt: null, estimatedMinutes: 5 });
    expect((await c.get(`/api/tasks/${id}`)).body.task).toMatchObject({
      linkedRef: EXAM.homeworkRef,
      dueAt: at('2027-01-05', '23:59'),
      estimatedMinutes: 45,
    });
    // Ni proposée par « Proposer des créneaux ».
    const res = await c.get('/api/calendar/suggestions?days=7');
    expect(res.body.suggestions).toEqual([]);
  });

  it('survit au détachement du compte scolaire, disparaît avec le compte Panel', async () => {
    const { c, plan, tasks } = await planned();
    await env.DB.prepare("DELETE FROM identities WHERE provider = 'ecoledirecte'").run();
    expect((await list(c)).tasks).toHaveLength(3);
    const moved = await c.patch(
      `/api/revision/sessions/${tasks[0]!.id}`,
      session('2027-01-06', '10:00'),
    );
    expect(moved.status).toBe(200);
    await env.DB.prepare('DELETE FROM users').run();
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM revision_plans WHERE id = ?')
      .bind(plan.id)
      .first<{ n: number }>();
    expect(left!.n).toBe(0);
  });
});
