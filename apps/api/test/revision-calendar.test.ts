import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RevisionPlan, RevisionResult, Task, TasksResponse } from '@panel/shared';
import { bootstrapAdmin, type Client, connectGoogle, registerUser, resetDb } from './helpers';
import {
  calendarHandler,
  compose,
  googleOAuthHandler,
  installFetchMock,
  newCalendarState,
  newGoogleState,
  type CalendarMockState,
} from './mocks';

/** Séances de révision dans Google Agenda (services/revision-calendar.ts), simulé par `calendarHandler`. */

/** Lundi 4 janvier 2027, 7 h à Paris. */
const NOW = '2027-01-04T06:00:00Z';
const EXAM = { homeworkRef: '4242:9103', subject: 'PHYSIQUE-CHIMIE', examDate: '2027-01-12' };
/** Limite de sous-requêtes d'un appel sur le plan gratuit de Cloudflare. */
const MAX_SUBREQUESTS = 50;

let cal: CalendarMockState;
let mock: ReturnType<typeof installFetchMock>;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date'] });
  await resetDb();
  cal = newCalendarState({ events: [dentist()] });
  mock = installFetchMock(compose(googleOAuthHandler(newGoogleState()), calendarHandler(cal)));
});
afterEach(() => {
  mock.restore();
  vi.useRealTimers();
});

/** Heure d'hiver à Paris : UTC + 1. */
const at = (day: string, time: string) => new Date(`${day}T${time}:00+01:00`).toISOString();
const session = (day: string, time: string, minutes = 45) => ({ start: at(day, time), minutes });
const SESSIONS = [
  session('2027-01-05', '17:30'),
  session('2027-01-09', '10:00'),
  session('2027-01-11', '17:30'),
];
/** Événement personnel : jamais modifié ni supprimé par un plan de révision. */
const dentist = () => ({
  id: 'dentiste',
  summary: 'Réviser : PHYSIQUE-CHIMIE',
  status: 'confirmed',
  start: { dateTime: at('2027-01-06', '08:00') },
  end: { dateTime: at('2027-01-06', '09:00') },
});

const create = (c: Client, body: Record<string, unknown> = {}) =>
  c.post<RevisionResult>('/api/revision/plans', { ...EXAM, sessions: SESSIONS, ...body });
const list = async (c: Client) => (await c.get<TasksResponse>('/api/tasks')).body;
const sync = (c: Client, force = true) => c.post('/api/revision/sync', { force });
const move = (c: Client, t: Task, to: { start: string; minutes: number }) =>
  c.patch<{ task: Task }>(`/api/revision/sessions/${t.id}`, to);

/** Événements de séances présents dans l'agenda, dans l'ordre de leur création. */
const events = () => cal.events.filter((e) => e.id !== 'dentiste' && e.status !== 'cancelled');
const eventOf = (t: Task) =>
  cal.events.find((e) => e.extendedProperties?.private.panelTaskId === t.id);
const states = (tasks: Task[]) =>
  [...tasks]
    .sort((a, b) => a.scheduledStart!.localeCompare(b.scheduledStart!))
    .map((t) => t.calendarState);
/** Le `n`-ième appel de cette méthode échoue, à partir de maintenant. */
const failNth = (method: string, n: number, how: number | 'lost') => {
  const before = cal.calls.filter((m) => m === method).length;
  cal.fail = (m, _path, count) => (m === method && count === before + n ? how : undefined);
};

async function connected(): Promise<Client> {
  const c = await bootstrapAdmin('admin');
  await connectGoogle(c, 'calendar');
  return c;
}
async function planned() {
  const c = await connected();
  const { body } = await create(c);
  return { c, plan: body.plan!, tasks: body.tasks };
}

afterEach(() => expect(cal.events[0]).toEqual(dentist()));

describe('envoi des séances validées', () => {
  it('ajoute chaque séance, avec la matière et le contrôle', async () => {
    const c = await connected();
    const res = await create(c);
    expect(res.body).toMatchObject({ created: true, removals: [], calendarError: null });
    expect(states(res.body.tasks)).toEqual(['synced', 'synced', 'synced']);
    const [first] = res.body.tasks;
    expect(events()).toHaveLength(3);
    expect(eventOf(first!)).toMatchObject({
      id: `panel${first!.id.replace(/-/g, '')}`,
      summary: 'Réviser : PHYSIQUE-CHIMIE',
      description: 'Pour le contrôle de PHYSIQUE-CHIMIE du mardi 12 janvier.',
      start: { dateTime: at('2027-01-05', '17:30'), timeZone: 'Europe/Paris' },
      end: { dateTime: at('2027-01-05', '18:15'), timeZone: 'Europe/Paris' },
      extendedProperties: { private: { panelPlanId: res.body.plan!.id } },
    });
    // Identifiants acceptés par Google : a-v et 0-9.
    for (const e of events()) expect(e.id).toMatch(/^[a-v0-9]{5,1024}$/);
    expect(first!.calendarEventId).toBe(eventOf(first!).id);
  });

  it('un ajout sur trois échoue : la séance manquante est connue, « Réessayer » n’ajoute qu’elle', async () => {
    const c = await connected();
    failNth('POST', 2, 503);
    const res = await create(c);
    expect(res.status).toBe(201);
    expect(res.body.calendarError).toBe('Erreur Google');
    expect(states(res.body.tasks)).toEqual(['synced', 'pending', 'synced']);
    expect(res.body.tasks[1]).toMatchObject({ calendarEventId: null });
    expect(events()).toHaveLength(2);

    cal.fail = null;
    const before = cal.calls.length;
    const retry = await c.post<RevisionResult>(`/api/revision/plans/${res.body.plan!.id}/sync`, {});
    expect(cal.calls.slice(before)).toEqual(['POST']);
    expect(retry.body.calendarError).toBeNull();
    expect(states(retry.body.tasks)).toEqual(['synced', 'synced', 'synced']);
    expect(events()).toHaveLength(3);
  });

  it('réponse perdue : l’événement déjà créé est repris, sans doublon', async () => {
    const c = await connected();
    failNth('POST', 2, 'lost');
    const res = await create(c);
    expect(states(res.body.tasks)).toEqual(['synced', 'pending', 'synced']);
    expect(events()).toHaveLength(3);
    cal.fail = null;
    // Supprimé entre-temps dans Google Agenda : la demande explicite le rétablit.
    eventOf(res.body.tasks[1]!).status = 'cancelled';
    const retry = await c.post<RevisionResult>(`/api/revision/plans/${res.body.plan!.id}/sync`, {});
    expect(states(retry.body.tasks)).toEqual(['synced', 'synced', 'synced']);
    expect(events()).toHaveLength(3);
    expect(cal.events).toHaveLength(4);
  });

  it('deux envois en même temps ne créent pas de doublon', async () => {
    const c = await connected();
    cal.fail = (method) => (method === 'POST' ? 500 : undefined);
    const { plan } = (await create(c)).body;
    cal.fail = null;
    const url = `/api/revision/plans/${plan!.id}/sync`;
    await Promise.all([c.post(url, {}), c.post(url, {}), c.post(url, {})]);
    expect(events()).toHaveLength(3);
    expect(states((await list(c)).tasks)).toEqual(['synced', 'synced', 'synced']);
  });

  it('accès refusé : s’arrête au premier refus et garde le plan dans Panel', async () => {
    const c = await connected();
    cal.fail = (method) => (method === 'POST' ? 403 : undefined);
    const res = await create(c);
    expect(res.status).toBe(201);
    expect(res.body.calendarError).toMatch(/Permission Google insuffisante/);
    expect(cal.calls.filter((m) => m === 'POST')).toHaveLength(1);
    expect(states(res.body.tasks)).toEqual(['pending', 'pending', 'pending']);
  });

  it('jeton refusé en cours d’envoi : renouvelé, puis reprise sans refaire ce qui est passé', async () => {
    const c = await connected();
    failNth('POST', 2, 401);
    const res = await create(c);
    expect(res.body.calendarError).toBeNull();
    expect(events()).toHaveLength(3);
    expect(cal.calls.filter((m) => m === 'POST')).toHaveLength(4);
  });

  it('sans Google Agenda relié, ou à la demande : rien n’est envoyé', async () => {
    const c = await connected();
    cal.fail = () => 500;
    expect((await create(c)).status).toBe(502);
    const before = cal.calls.length;
    const res = await create(c, { google: false });
    expect(res.status).toBe(201);
    expect(states(res.body.tasks)).toEqual([null, null, null]);
    expect(cal.calls.length).toBe(before);
    cal.fail = null;
    // Une modification ne l'y ajoute pas non plus : il faut le demander.
    await move(c, res.body.tasks[0]!, session('2027-01-05', '18:00'));
    expect(events()).toHaveLength(0);
    const added = await c.post<RevisionResult>(`/api/revision/plans/${res.body.plan!.id}/sync`, {});
    expect(states(added.body.tasks)).toEqual(['synced', 'synced', 'synced']);
    expect(eventOf(res.body.tasks[0]!).start.dateTime).toBe(at('2027-01-05', '18:00'));

    const bob = await registerUser('bob');
    const own = await create(bob);
    expect(states(own.body.tasks)).toEqual([null, null, null]);
    const refused = await bob.post(`/api/revision/plans/${own.body.plan!.id}/sync`, {});
    expect(refused.body.error.code).toBe('google_not_connected');
    expect((await bob.post(`/api/revision/plans/${res.body.plan!.id}/sync`, {})).status).toBe(404);
  });
});

describe('modifications faites dans Panel', () => {
  it('cocher, décocher et déplacer mettent l’événement à jour', async () => {
    const { c, tasks } = await planned();
    const t = tasks[0]!;
    // Couleur choisie dans Google Agenda : conservée.
    eventOf(t).colorId = '7';
    await c.patch(`/api/tasks/${t.id}`, { status: 'done' });
    expect(eventOf(t)).toMatchObject({ summary: 'Fait : Réviser : PHYSIQUE-CHIMIE', colorId: '7' });
    await c.patch(`/api/tasks/${t.id}`, { status: 'todo' });
    expect(eventOf(t).summary).toBe('Réviser : PHYSIQUE-CHIMIE');
    const res = await move(c, t, session('2027-01-06', '18:00', 30));
    expect(res.body.task).toMatchObject({ calendarState: 'synced' });
    expect(eventOf(t)).toMatchObject({
      start: { dateTime: at('2027-01-06', '18:00') },
      end: { dateTime: at('2027-01-06', '18:30') },
    });
    expect(events()).toHaveLength(3);
  });

  it('la fenêtre du plan ajoute, déplace et retire les événements', async () => {
    const { c, plan, tasks } = await planned();
    const res = await c.put<RevisionResult>(`/api/revision/plans/${plan.id}`, {
      ...EXAM,
      sessions: [
        { id: tasks[0]!.id, ...session('2027-01-05', '17:45') },
        session('2027-01-10', '10:00', 30),
      ],
    });
    expect(res.body).toMatchObject({ removals: [], calendarError: null });
    expect(
      events()
        .map((e) => e.start.dateTime)
        .sort(),
    ).toEqual([at('2027-01-05', '17:45'), at('2027-01-10', '10:00')]);
  });

  it('un contrôle déplacé change la description de toutes les séances, faites comprises', async () => {
    const { c, plan, tasks } = await planned();
    await c.patch(`/api/tasks/${tasks[0]!.id}`, { status: 'done' });
    await c.put(`/api/revision/plans/${plan.id}`, {
      ...EXAM,
      examDate: '2027-01-20',
      sessions: tasks.slice(1).map((t) => ({ id: t.id, start: t.scheduledStart, minutes: 45 })),
    });
    for (const e of events()) expect(e.description).toContain('mercredi 20 janvier');
  });

  it('en panne, la séance est cochée quand même et part à la synchronisation suivante', async () => {
    const { c, tasks } = await planned();
    const t = tasks[0]!;
    cal.fail = () => 500;
    const res = await c.patch<{ task: Task }>(`/api/tasks/${t.id}`, { status: 'done' });
    expect(res.body.task).toMatchObject({
      status: 'done',
      calendarState: 'pending',
      calendarEventId: eventOf(t).id,
    });
    expect((await sync(c)).body).toMatchObject({ changed: false, calendarError: 'Erreur Google' });
    cal.fail = null;
    expect((await sync(c)).body).toEqual({ changed: true, calendarError: null });
    expect(eventOf(t).summary).toMatch(/^Fait : /);
    expect(states((await list(c)).tasks)).toEqual(['synced', 'synced', 'synced']);
  });

  it('supprime l’événement d’une séance ; refusé, il reste à retirer', async () => {
    const { c, tasks } = await planned();
    const removed = await c.del(`/api/tasks/${tasks[0]!.id}`);
    expect(removed.body).toEqual({ ok: true, removals: [], calendarError: null });
    expect(events()).toHaveLength(2);

    cal.fail = (method) => (method === 'DELETE' ? 500 : undefined);
    const refused = await c.del(`/api/tasks/${tasks[1]!.id}`);
    const left = { id: tasks[1]!.id, homeworkRef: EXAM.homeworkRef, start: SESSIONS[1]!.start };
    expect(refused.body).toMatchObject({ removals: [left], calendarError: 'Erreur Google' });
    const after = await list(c);
    expect(after.tasks.map((t) => t.id)).toEqual([tasks[2]!.id]);
    expect(after.revisionRemovals).toEqual([left]);
    // Supprimée pour l'utilisateur : ni lisible, ni modifiable, ni supprimable une seconde fois.
    expect((await c.get(`/api/tasks/${tasks[1]!.id}`)).status).toBe(404);
    expect((await c.patch(`/api/tasks/${tasks[1]!.id}`, { status: 'done' })).status).toBe(404);
    expect((await c.del(`/api/tasks/${tasks[1]!.id}`)).status).toBe(404);

    cal.fail = null;
    await sync(c, false);
    expect((await list(c)).revisionRemovals).toEqual([]);
    expect(events()).toHaveLength(1);
  });

  it('supprime tout le plan d’un coup, en réessayant ce qui a échoué', async () => {
    const { c, plan } = await planned();
    failNth('DELETE', 2, 503);
    const res = await c.del(`/api/revision/plans/${plan.id}`);
    expect(res.body).toMatchObject({ calendarError: 'Erreur Google' });
    expect(res.body.removals).toHaveLength(1);
    expect(events()).toHaveLength(1);
    expect(await list(c)).toMatchObject({ tasks: [], revisionPlans: [] });
    // Un nouveau plan ne se mélange pas à ce qui reste à retirer.
    cal.fail = null;
    const again = await create(c, { sessions: [session('2027-01-07', '18:00')] });
    expect(again.status).toBe(201);
    expect(again.body.removals).toEqual([]);
    expect(events().map((e) => e.start.dateTime)).toEqual([at('2027-01-07', '18:00')]);
  });

  it('un événement déjà supprimé dans Google ne bloque pas la suppression du plan', async () => {
    const { c, plan } = await planned();
    cal.fail = (method) => (method === 'DELETE' ? 410 : undefined);
    const res = await c.del(`/api/revision/plans/${plan.id}`);
    expect(res.body).toEqual({ removals: [], calendarError: null });
  });

  it('une séance ne se déplace pas par la route des événements', async () => {
    const { c, tasks } = await planned();
    const res = await c.patch(`/api/calendar/events/${tasks[0]!.calendarEventId}`, {
      start: at('2027-01-06', '10:00'),
      end: at('2027-01-06', '11:00'),
    });
    expect(res.body.error.code).toBe('revision_session');
    expect(eventOf(tasks[0]!).start.dateTime).toBe(SESSIONS[0]!.start);
  });
});

describe('modifications faites dans Google Agenda', () => {
  const setTime = (t: Task, start: string, end: string) =>
    Object.assign(eventOf(t), { start: { dateTime: start }, end: { dateTime: end } });

  it('une séance déplacée est suivie, au plus toutes les 5 minutes sauf demande', async () => {
    const { c, tasks } = await planned();
    setTime(tasks[0]!, at('2027-01-07', '20:00'), at('2027-01-07', '21:00'));
    expect((await sync(c, false)).body).toEqual({ changed: true, calendarError: null });
    const moved = (await list(c)).tasks.find((t) => t.id === tasks[0]!.id);
    expect(moved).toMatchObject({
      scheduledStart: at('2027-01-07', '20:00'),
      scheduledEnd: at('2027-01-07', '21:00'),
      estimatedMinutes: 60,
      dueAt: at('2027-01-07', '23:59'),
      calendarState: 'synced',
    });

    setTime(tasks[0]!, at('2027-01-08', '20:00'), at('2027-01-08', '21:00'));
    const before = cal.calls.length;
    expect((await sync(c, false)).body.changed).toBe(false);
    expect(cal.calls.length).toBe(before);
    expect((await sync(c, true)).body.changed).toBe(true);
    vi.setSystemTime(Date.parse(NOW) + 6 * 60_000);
    setTime(tasks[0]!, at('2027-01-05', '20:00'), at('2027-01-05', '21:00'));
    expect((await sync(c, false)).body.changed).toBe(true);
  });

  it('une séance supprimée disparaît de Panel, la dernière emporte le plan', async () => {
    const { c, tasks } = await planned();
    eventOf(tasks[0]!).status = 'cancelled';
    await sync(c);
    const after = await list(c);
    expect(after.tasks).toHaveLength(2);
    expect(after.revisionPlans).toHaveLength(1);
    // Effacés pour de bon : Google répond 404.
    cal.events = cal.events.filter((e) => e.id === 'dentiste');
    await sync(c);
    expect(await list(c)).toMatchObject({ tasks: [], revisionPlans: [], revisionRemovals: [] });
  });

  it('une panne pendant la lecture ne supprime jamais rien', async () => {
    const { c, tasks } = await planned();
    eventOf(tasks[0]!).status = 'cancelled';
    for (const fail of [
      () => 500,
      () => 'lost' as const,
      () => 403,
      // La liste répond, mais pas la vérification de l'événement absent.
      (method: string, path: string) =>
        method === 'GET' && !path.endsWith('/events') ? 500 : undefined,
    ]) {
      cal.fail = fail;
      const res = await sync(c);
      expect(res.body.changed).toBe(false);
      expect(res.body.calendarError).toEqual(expect.any(String));
      expect((await list(c)).tasks).toHaveLength(3);
    }
  });

  it('un événement absent de la liste est vérifié avant d’être cru supprimé', async () => {
    const { c, tasks } = await planned();
    // Déplacé bien avant la période lue.
    setTime(tasks[2]!, at('2026-12-20', '10:00'), at('2026-12-20', '11:00'));
    await sync(c);
    const { tasks: after } = await list(c);
    expect(after).toHaveLength(3);
    expect(after.find((t) => t.id === tasks[2]!.id)!.scheduledStart).toBe(
      at('2026-12-20', '10:00'),
    );
  });

  it('un événement passé sur la journée entière garde l’heure de Panel', async () => {
    const { c, tasks } = await planned();
    Object.assign(eventOf(tasks[0]!), {
      start: { date: '2027-01-05' },
      end: { date: '2027-01-06' },
    });
    expect((await sync(c)).body).toEqual({ changed: false, calendarError: null });
    await c.patch(`/api/tasks/${tasks[0]!.id}`, { status: 'done' });
    expect(eventOf(tasks[0]!).start).toMatchObject({ dateTime: SESSIONS[0]!.start, date: null });
  });

  it('une modification en attente dans Panel part avant la lecture', async () => {
    const { c, tasks } = await planned();
    cal.fail = (method) => (method === 'PATCH' ? 500 : undefined);
    const res = await move(c, tasks[0]!, session('2027-01-06', '18:00'));
    expect(res.body.task.calendarState).toBe('pending');
    await sync(c);
    expect((await list(c)).tasks.find((t) => t.id === tasks[0]!.id)!.scheduledStart).toBe(
      at('2027-01-06', '18:00'),
    );
    cal.fail = null;
    await sync(c);
    expect(eventOf(tasks[0]!).start.dateTime).toBe(at('2027-01-06', '18:00'));
  });

  it('ne lit plus un plan dont le contrôle est passé', async () => {
    const { c, tasks } = await planned();
    vi.setSystemTime(new Date('2027-01-13T08:00:00Z'));
    eventOf(tasks[0]!).status = 'cancelled';
    expect((await sync(c)).body.changed).toBe(false);
    expect((await list(c)).tasks).toHaveLength(3);
  });
});

describe('compte Google détaché', () => {
  it('garde le plan dans Panel ; rattaché, il retrouve ses événements sans doublon', async () => {
    const { c, plan, tasks } = await planned();
    cal.fail = (method) => (method === 'DELETE' ? 500 : undefined);
    await c.del(`/api/tasks/${tasks[0]!.id}`);
    cal.fail = null;
    expect((await c.post('/api/google/revoke', {})).status).toBe(200);
    const kept = await list(c);
    expect(states(kept.tasks)).toEqual([null, null]);
    expect(kept.revisionRemovals).toEqual([]);
    expect(kept.tasks.every((t) => t.calendarEventId === null)).toBe(true);
    // Les événements restent dans Google Agenda.
    expect(events()).toHaveLength(3);
    const before = cal.calls.length;
    await sync(c);
    await c.patch(`/api/tasks/${tasks[1]!.id}`, { status: 'done' });
    expect(cal.calls.length).toBe(before);
    await c.patch(`/api/tasks/${tasks[1]!.id}`, { status: 'todo' });

    await connectGoogle(c, 'calendar');
    const res = await c.post<RevisionResult>(`/api/revision/plans/${plan.id}/sync`, {});
    expect(states(res.body.tasks)).toEqual(['synced', 'synced']);
    expect(events()).toHaveLength(3);
  });

  it('connexion expirée : Panel continue, et dit quoi faire', async () => {
    const { c, tasks } = await planned();
    vi.setSystemTime(Date.parse(NOW) + 2 * 3600_000);
    mock.restore();
    const google = newGoogleState();
    google.refreshError = 'invalid_grant';
    mock = installFetchMock(compose(googleOAuthHandler(google), calendarHandler(cal)));
    const res = await c.patch<{ task: Task }>(`/api/tasks/${tasks[0]!.id}`, { status: 'done' });
    expect(res.body.task).toMatchObject({ status: 'done', calendarState: 'pending' });
    expect((await sync(c)).body.calendarError).toMatch(/expiré/);
  });
});

describe('limites du plan gratuit', () => {
  const SIX = ['05', '06', '07', '08', '09', '10'].map((d) => session(`2027-01-${d}`, '18:00'));
  const count = async (run: () => Promise<unknown>) => {
    const before = mock.calls.length;
    await run();
    return mock.calls.length - before;
  };

  it('six séances, pire cas : moins de 50 requêtes par appel', async () => {
    const c = await connected();
    // Chaque création est déjà connue de Google : deux requêtes par séance.
    const ids: string[] = [];
    cal.fail = (method, path) => {
      if (method === 'POST' && path.endsWith('/events')) return 409;
      if (method === 'PATCH') return 500;
      return undefined;
    };
    let plan: RevisionPlan | null = null;
    expect(
      await count(async () => (plan = (await create(c, { sessions: SIX })).body.plan)),
    ).toBeLessThan(MAX_SUBREQUESTS);
    cal.fail = null;
    await c.post(`/api/revision/plans/${plan!.id}/sync`, {});
    ids.push(...events().map((e) => e.id));
    expect(new Set(ids).size).toBe(6);
    // Six séances remplacées par six autres.
    const next = SIX.map((s) => ({ ...s, start: new Date(Date.parse(s.start) + 3600_000) }));
    expect(
      await count(() => c.put(`/api/revision/plans/${plan!.id}`, { ...EXAM, sessions: next })),
    ).toBeLessThan(MAX_SUBREQUESTS);
    expect(events()).toHaveLength(6);
  });

  it('beaucoup de séances disparues : vérifiées en plusieurs fois', async () => {
    const c = await connected();
    for (let i = 0; i < 4; i++) {
      const sessions = SIX.map((s) => ({
        ...s,
        start: new Date(Date.parse(s.start) + i * 3600_000).toISOString(),
      }));
      const res = await create(c, { homeworkRef: `4242:${i + 1}`, sessions });
      expect(res.status).toBe(201);
    }
    expect(events()).toHaveLength(24);
    cal.events = cal.events.filter((e) => e.id === 'dentiste');
    expect(await count(() => sync(c))).toBeLessThan(MAX_SUBREQUESTS);
    expect((await list(c)).tasks).toHaveLength(12);
    await sync(c);
    expect(await list(c)).toMatchObject({ tasks: [], revisionPlans: [] });
  });

  it('peu de requêtes D1 par appel', async () => {
    const c = await connected();
    const prepare = vi.spyOn(env.DB, 'prepare');
    const { body } = await create(c, { sessions: SIX });
    expect(prepare.mock.calls.length).toBeLessThan(50);
    // Pire cas : toutes les séances déplacées, avec un nouvel objectif.
    prepare.mockClear();
    const res = await c.put(`/api/revision/plans/${body.plan!.id}`, {
      ...EXAM,
      sessions: body.tasks.map((t: Task) => ({
        id: t.id,
        start: new Date(Date.parse(t.scheduledStart!) + 15 * 60_000).toISOString(),
        minutes: 30,
        objective: 'Revoir le cours.',
      })),
    });
    expect(res.status).toBe(200);
    expect(prepare.mock.calls.length).toBeLessThan(50);
    prepare.mockRestore();
  });
});
