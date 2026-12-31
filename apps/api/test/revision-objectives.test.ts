import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RevisionAvailability, Task } from '@panel/shared';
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

/** Objectifs des séances de révision par l'IA reliée (services/revision-objectives.ts). L'IA est simulée. */

/** Lundi 4 janvier 2027, 7 h à Paris. */
const NOW = '2027-01-04T06:00:00Z';
const EXAM = { homeworkRef: '4242:9103', subject: 'PHYSIQUE-CHIMIE', examDate: '2027-01-12' };
const STATEMENT = 'Contrôle sur le chapitre « Mouvement et interactions ».';
const at = (day: string, time: string) => new Date(`${day}T${time}:00+01:00`).toISOString();
const SESSIONS = [
  { start: at('2027-01-05', '17:30'), minutes: 45 },
  { start: at('2027-01-11', '17:30'), minutes: 45 },
];
const ASK = {
  subject: EXAM.subject,
  statement: STATEMENT,
  sessions: [
    { daysBefore: 7, minutes: 45 },
    { daysBefore: 1, minutes: 30 },
  ],
};

let mock: ReturnType<typeof installFetchMock>;
let cal: CalendarMockState;
/** Réponse de l'IA : objectifs, texte brut ou réponse HTTP. */
let answer: () => { index: number; objective: string }[] | string | Response;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date'] });
  await resetDb(['ai_settings']);
  cal = newCalendarState();
  answer = () => [
    { index: 0, objective: 'Apprendre les définitions du cours.' },
    { index: 1, objective: 'Revoir les points fragiles.' },
  ];
  mock = installFetchMock(
    compose(
      (call) => {
        if (call.url.origin !== 'https://api.openai.com') return undefined;
        if (call.url.pathname.endsWith('/models'))
          return Response.json({ data: [{ id: 'gpt-5.6-luna' }] });
        const res = answer();
        if (res instanceof Response) return res;
        const content = typeof res === 'string' ? res : JSON.stringify({ objectives: res });
        return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
      },
      googleOAuthHandler(newGoogleState()),
      calendarHandler(cal),
    ),
  );
});
afterEach(() => {
  mock.restore();
  vi.useRealTimers();
});

const linkAi = (c: Client) =>
  c.put('/api/ai', { provider: 'openai', apiKey: 'sk-test-1234567890' });
const account = async () => {
  const c = await bootstrapAdmin('admin');
  expect((await linkAi(c)).status).toBe(200);
  return c;
};
const ask = (c: Client, body: object = ASK) => c.post('/api/revision/objectives', body);
const asked = () =>
  mock.calls
    .filter((c) => c.url.pathname.endsWith('/chat/completions'))
    .map((c) => JSON.parse(c.body));
const plan = (c: Client, objectives: (string | null)[]) =>
  c.post('/api/revision/plans', {
    ...EXAM,
    sessions: SESSIONS.map((s, i) => ({ ...s, objective: objectives[i] })),
  });
const descriptions = (tasks: Task[]) => tasks.map((t) => t.description);

describe('objectifs proposés par l’IA', () => {
  it('sans IA reliée : rien n’est proposé ni envoyé', async () => {
    const c = await bootstrapAdmin('admin');
    const availability = () =>
      c.get<RevisionAvailability>(`/api/revision/availability?examDate=${EXAM.examDate}`);
    expect((await availability()).body.aiLinked).toBe(false);
    const res = await ask(c);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ai_not_linked');
    expect(asked()).toHaveLength(0);
    await linkAi(c);
    expect((await availability()).body.aiLinked).toBe(true);
  });

  it('IA sans clé : laissée au navigateur', async () => {
    const c = await bootstrapAdmin('admin');
    await c.put('/api/ai', { provider: 'ovh' });
    const { body } = await c.get(`/api/revision/availability?examDate=${EXAM.examDate}`);
    expect(body).toMatchObject({ aiLinked: false, aiKeyless: true });
    expect((await ask(c)).body.error.code).toBe('ai_not_linked');
    expect(asked()).toHaveLength(0);
  });

  it('un objectif par séance ; l’énoncé est transmis comme une donnée, sans être gardé', async () => {
    const c = await account();
    const res = await ask(c);
    expect(res.status).toBe(200);
    expect(res.body.objectives).toEqual([
      'Apprendre les définitions du cours.',
      'Revoir les points fragiles.',
    ]);
    const [request] = asked();
    const [system, user] = request.messages;
    expect(system.content).not.toContain('Mouvement');
    expect(JSON.parse(user.content)).toEqual({
      subject: EXAM.subject,
      statement: STATEMENT,
      sessions: [
        { index: 0, daysBefore: 7, minutes: 45 },
        { index: 1, daysBefore: 1, minutes: 30 },
      ],
    });
    for (const table of ['tasks', 'revision_plans', 'logs', 'ai_settings']) {
      const { results } = await env.DB.prepare(`SELECT * FROM ${table}`).all();
      expect(JSON.stringify(results)).not.toContain('Mouvement');
    }
  });

  it('nombre différent, ordre, longueur et retours à la ligne : chaque séance garde le sien', async () => {
    const c = await account();
    answer = () => [
      { index: 5, objective: 'Hors du plan.' },
      { index: 1, objective: `  Refaire\n les   exercices. ${'x'.repeat(400)}` },
    ];
    const { body } = await ask(c);
    expect(body.objectives[0]).toBeNull();
    expect(body.objectives[1]).toMatch(/^Refaire les exercices\. x+$/);
    expect(body.objectives[1]).toHaveLength(300);
  });

  it.each([
    ['réponse illisible', () => 'pas du JSON', 502, 'ai_bad_output'],
    ['autre format', () => '{"autre":1}', 502, 'ai_bad_output'],
    ['aucun objectif', () => [], 502, 'ai_bad_output'],
    ['clé refusée', () => new Response('', { status: 401 }), 400, 'ai_invalid_key'],
    ['quota', () => new Response('', { status: 429 }), 502, 'ai_quota'],
    ['panne', () => new Response('', { status: 503 }), 502, 'ai_unavailable'],
  ])('%s : message clair', async (_, response, status, code) => {
    const c = await account();
    answer = response;
    const res = await ask(c);
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
    expect(res.body.error.message).toBeTruthy();
    // Une clé refusée se voit aussi dans les paramètres.
    expect((await c.get('/api/ai')).body.settings.status).toBe(
      code === 'ai_invalid_key' ? 'invalid_key' : 'ok',
    );
  });

  it('refuse un énoncé trop long et trop de demandes', async () => {
    const c = await account();
    expect((await ask(c, { ...ASK, statement: 'a'.repeat(2001) })).status).toBe(400);
    expect((await ask(c, { ...ASK, sessions: [] })).status).toBe(400);
    for (let i = 0; i < 18; i++) expect((await ask(c)).status).toBe(200);
    expect((await ask(c)).status).toBe(429);
    expect(asked()).toHaveLength(18);
  });

  it('chaque compte utilise sa propre IA', async () => {
    await account();
    const other = await registerUser('autre');
    expect((await ask(other)).body.error.code).toBe('ai_not_linked');
    expect(asked()).toHaveLength(0);
  });
});

describe('objectifs enregistrés avec le plan', () => {
  it('gardés dans la tâche ; modifiés, effacés ou laissés à la modification du plan', async () => {
    const c = await bootstrapAdmin('admin');
    const { body } = await plan(c, ['Apprendre le cours.', null]);
    expect(descriptions(body.tasks)).toEqual(['Apprendre le cours.', null]);
    const update = async (objectives: (string | null | undefined)[]) => {
      const res = await c.put(`/api/revision/plans/${body.plan.id}`, {
        ...EXAM,
        sessions: SESSIONS.map((s, i) => ({
          ...s,
          id: body.tasks[i].id,
          objective: objectives[i],
        })),
      });
      expect(res.status).toBe(200);
      return descriptions(res.body.tasks);
    };
    expect(await update([undefined, 'S’entraîner.'])).toEqual([
      'Apprendre le cours.',
      'S’entraîner.',
    ]);
    expect(await update([null, undefined])).toEqual([null, 'S’entraîner.']);
    expect(await update([undefined, '  '])).toEqual([null, null]);
    expect((await plan(c, ['a'.repeat(301)])).status).toBe(400);
  });

  it('repris dans l’événement Google, renvoyé quand l’objectif change', async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'calendar');
    const { body } = await plan(c, ['Apprendre le cours.', 'Refaire les exercices.']);
    expect(body.calendarError).toBeNull();
    const texts = () => cal.events.map((e: any) => String(e.description)).sort();
    expect(texts()[0]).toMatch(/^Apprendre le cours\.\n\nPour le contrôle de PHYSIQUE-CHIMIE/);
    const res = await c.put(`/api/revision/plans/${body.plan.id}`, {
      ...EXAM,
      sessions: SESSIONS.map((s, i) => ({
        ...s,
        id: body.tasks[i].id,
        ...(i === 0 && { objective: 'Faire une fiche.' }),
      })),
    });
    expect(res.body.tasks.every((t: Task) => t.calendarState === 'synced')).toBe(true);
    expect(texts()[0]).toMatch(/^Faire une fiche\./);
    expect(texts()[1]).toMatch(/^Refaire les exercices\./);
    expect(cal.events).toHaveLength(2);
  });
});
