import { AI_KEYLESS_MODEL } from '@panel/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';
import { askKeyless, keylessTurn } from '../src/panel/ai/keyless';
import { analyzeNextMails } from '../src/panel/mail/keylessAnalysis';
import { proposeKeyless } from '../src/panel/revision/objectives';

/** IA sans clé d'OVHcloud, appelée par le navigateur. Le réseau est simulé. */
const reply = (content: string, finish_reason = 'stop') =>
  Response.json({ choices: [{ finish_reason, message: { content } }] });
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  // Chaque test part d'une minute vierge.
  vi.useFakeTimers({ now: (nextStart += 3600_000) });
  fetchMock = vi.fn(async () => reply('{"ok":true}'));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
let nextStart = Date.UTC(2027, 0, 4);

describe('IA sans clé', () => {
  it('n’envoie ni clé, ni cookie, ni référent', async () => {
    expect(await askKeyless([{ role: 'user', content: 'JSON' }])).toEqual({ ok: true });
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toMatchObject({
      model: AI_KEYLESS_MODEL,
      reasoning_effort: 'none',
    });
  });

  it.each([
    ['quota', () => new Response('', { status: 429 })],
    ['unavailable', () => new Response('', { status: 500 })],
    ['unavailable', () => Promise.reject(new TypeError('réseau'))],
    ['bad_output', () => reply('{"ok":', 'length')],
    ['bad_output', () => reply('pas du JSON')],
  ])('échec %s', async (code, response) => {
    fetchMock.mockImplementation(async () => response());
    await expect(askKeyless([])).rejects.toMatchObject({ code });
  });

  it('attend au-delà de deux requêtes par minute, sauf si la page est quittée', async () => {
    expect(await keylessTurn()).toBe(true);
    expect(await keylessTurn()).toBe(true);
    const leave = new AbortController();
    const left = keylessTurn(leave.signal);
    leave.abort();
    expect(await left).toBe(false);
    let turn = false;
    void keylessTurn().then((ok) => (turn = ok));
    await vi.advanceTimersByTimeAsync(59_000);
    expect(turn).toBe(false);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(turn).toBe(true);
  });
});

describe('mails analysés par le navigateur', () => {
  const mails = ['a', 'b', 'c', 'd'].map((id) => ({ id, messages: [] }));
  let post: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    post = vi
      .spyOn(api, 'post')
      .mockImplementation(async (path: unknown) =>
        String(path).endsWith('/keyless') ? { mails } : { list: {} },
      );
  });
  afterEach(() => vi.restoreAllMocks());
  const saved = () =>
    post.mock.calls.filter(([path]: unknown[]) => String(path).endsWith('/answers'));

  it('deux requêtes à l’API pour quatre mails', async () => {
    const done = analyzeNextMails(new AbortController().signal);
    await vi.advanceTimersByTimeAsync(70_000);
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(post).toHaveBeenCalledTimes(2);
    const answer = { ok: true };
    expect(saved()[0]![1]).toEqual({ answers: mails.map(({ id }) => ({ id, answer })) });
  });

  it('page quittée : les avis déjà obtenus sont enregistrés', async () => {
    const leave = new AbortController();
    const done = analyzeNextMails(leave.signal);
    await vi.advanceTimersByTimeAsync(1_000);
    leave.abort();
    await done;
    const { answers } = saved()[0]![1] as { answers: { id: string }[] };
    expect(answers.map((a) => a.id)).toEqual(['a', 'b']);
  });

  it('limite atteinte : arrêt, sans insister', async () => {
    fetchMock
      .mockImplementationOnce(async () => reply('illisible'))
      .mockImplementationOnce(async () => new Response('', { status: 429 }));
    await analyzeNextMails(new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(saved()[0]![1]).toEqual({ answers: [{ id: 'a' }], error: 'quota' });
  });
});

describe('objectifs de révision sans clé', () => {
  const input = {
    subject: 'PHYSIQUE-CHIMIE',
    statement: 'Mouvement "et" interactions\n'.repeat(70),
    sessions: [
      { daysBefore: 7, minutes: 45 },
      { daysBefore: 1, minutes: 30 },
    ],
  };

  it('tient dans la limite et garde un objectif par séance', async () => {
    fetchMock.mockImplementation(async () => reply('{"objectives":["  Apprendre\\n le cours. "]}'));
    expect(await proposeKeyless(input)).toEqual(['Apprendre le cours.', null]);
    const { messages } = JSON.parse(fetchMock.mock.calls[0]![1].body);
    const size = messages.reduce((n: number, m: { content: string }) => n + m.content.length, 0);
    expect(size).toBeLessThanOrEqual(970);
    expect(JSON.parse(messages[1].content).sessions).toEqual([
      [7, 45],
      [1, 30],
    ]);
  });

  it.each(['null', '{}', '{"objectives":[]}', '{"objectives":"x"}'])(
    'réponse inutilisable : %s',
    async (content) => {
      fetchMock.mockImplementation(async () => reply(content));
      await expect(proposeKeyless(input)).rejects.toMatchObject({ code: 'bad_output' });
    },
  );
});
