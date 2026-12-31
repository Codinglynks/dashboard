import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AI_KEYLESS_MODEL, type AiKeyedProvider } from '@panel/shared';
import { runScheduled } from '../src/cron';
import { CRON_AI } from '../src/services/cron-sync';
import { mailText } from '../src/services/mail-analysis';
import {
  bootstrapAdmin,
  connectGoogle,
  registerUser,
  resetDb,
  userIdOf,
  type Client,
} from './helpers';
import {
  compose,
  gmailHandler,
  googleOAuthHandler,
  installFetchMock,
  newGmailState,
  newGoogleState,
  SCOPE,
  type GmailMockState,
  type MockHandler,
  type MockMail,
} from './mocks';

const KEY = 'cle-secrete-de-test-123456';
const now = Date.now();
const mail = (id: string, body: string, over: Partial<MockMail> = {}): MockMail => ({
  id,
  from: `Auteur ${id} <${id}@example.com>`,
  subject: `Objet ${id}`,
  date: now - 1000,
  unread: false,
  body,
  ...over,
});
const question = () => mail('mailq', 'Peux-tu m’envoyer le plan ?', { date: now - 5000 });
const info = () => mail('maili', 'Le cours est en salle 12.');
const news = () =>
  mail('mailn', 'Vous venez ?', { headers: [{ name: 'List-Unsubscribe', value: '<x>' }] });

interface Verdict {
  index: number;
  needsReply: boolean;
  minutes: number;
  dueDate: string;
}

const HOSTS: Record<AiKeyedProvider, string> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com',
  gemini: 'https://generativelanguage.googleapis.com',
  mistral: 'https://api.mistral.ai',
};
const MODELS: Record<AiKeyedProvider, unknown> = {
  anthropic: {
    data: [{ id: 'claude-opus-5-6' }, { id: 'claude-haiku-4-5' }, { id: 'claude-haiku-5-5' }],
  },
  openai: { data: [{ id: 'gpt-5.6-sol' }, { id: 'text-embedding-3' }, { id: 'gpt-5.6-luna' }] },
  gemini: {
    models: ['gemini-3.5-pro', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-image'].map((id) => ({
      name: `models/${id}`,
      supportedGenerationMethods: ['generateContent'],
    })),
  },
  mistral: {
    data: ['mistral-large-latest', 'mistral-small-latest'].map((id) => ({
      id,
      capabilities: { completion_chat: true },
    })),
  },
};
const DEFAULTS: Record<AiKeyedProvider, string> = {
  anthropic: 'claude-haiku-5-5',
  openai: 'gpt-5.6-luna',
  gemini: 'gemini-3.5-flash-lite',
  mistral: 'mistral-small-latest',
};

let gmail: GmailMockState;
let mock: ReturnType<typeof installFetchMock>;
/** Réponse de l'IA : avis, texte brut, réponse HTTP d'erreur ou panne. */
let answer: (input: { index: number; from: string; text: string }[]) => Verdict[] | string;
let failure: (() => Response) | null;

const aiHandler: MockHandler = (call) => {
  const provider = (Object.keys(HOSTS) as AiKeyedProvider[]).find(
    (p) => HOSTS[p] === call.url.origin,
  );
  if (!provider) return undefined;
  if (failure) return failure();
  if (call.url.pathname.endsWith('/models')) return Response.json(MODELS[provider]);
  const body = JSON.parse(call.body);
  const user =
    provider === 'gemini' ? body.contents[0].parts[0].text : body.messages.at(-1).content;
  const res = answer(JSON.parse(user).mails);
  const text = typeof res === 'string' ? res : JSON.stringify({ mails: res });
  if (provider === 'anthropic')
    return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
  if (provider === 'gemini')
    return Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
    });
  return Response.json({ choices: [{ finish_reason: 'stop', message: { content: text } }] });
};

beforeEach(async () => {
  await resetDb();
  const google = newGoogleState({
    email: 'moi@example.com',
    grantedScope: `openid email profile ${SCOPE.gmailReadonly}`,
  });
  gmail = newGmailState([question(), info(), news()]);
  failure = null;
  answer = (mails) =>
    mails.map((m) => ({ index: m.index, needsReply: false, minutes: 0, dueDate: '' }));
  mock = installFetchMock(compose(googleOAuthHandler(google), gmailHandler(gmail), aiHandler));
});
afterEach(() => mock.restore());

async function connected(provider: AiKeyedProvider | null = null): Promise<Client> {
  const c = await bootstrapAdmin('admin');
  await connectGoogle(c, 'gmail');
  if (provider) expect((await c.put('/api/ai', { provider, apiKey: KEY })).status).toBe(200);
  return c;
}
const aiCalls = () =>
  mock.calls.filter((c) => Object.values(HOSTS).includes(c.url.origin) && c.method === 'POST');
const inbox = async (c: Client) => (await c.get('/api/gmail/threads?label=INBOX')).body.list;
const analyze = async (c: Client) => (await c.post('/api/gmail/replies/analyze')).body.list;
const ids = (list: any) => list.threads.map((t: any) => t.id);
const resync = async (c: Client) => {
  await env.DB.prepare("UPDATE sync_state SET cursor = NULL WHERE kind = 'gmail'").run();
  return (await c.post('/api/gmail/sync', { label: 'INBOX' })).body.list;
};

describe('mails à répondre sans IA', () => {
  it('passe avant les autres, sur la liste et l’accueil, sans enregistrer l’extrait', async () => {
    const c = await connected();
    const list = await inbox(c);
    expect(ids(list)[0]).toBe('t-mailq');
    expect(list.threads[0].reply).toEqual({ source: 'rules', minutes: null, dueDate: null });
    expect(list.threads.slice(1).every((t: any) => t.reply === null)).toBe(true);
    expect(list.analysisPending).toBe(false);
    const { mails } = (await c.get('/api/dashboard/today')).body;
    expect(mails.data).toMatchObject({ toReplyTotal: 1, toReply: [{ id: 'mailq' }] });
    const rows = await env.DB.prepare('SELECT * FROM gmail_messages').all();
    expect(JSON.stringify(rows.results)).not.toContain('envoyer le plan');
  });

  it('« Pas de réponse à donner » est réversible et ne vaut que pour ce message', async () => {
    const c = await connected();
    await inbox(c);
    const path = '/api/gmail/threads/t-mailq/reply';
    expect((await c.post(path, { needed: false })).status).toBe(200);
    expect((await inbox(c)).threads.find((t: any) => t.id === 't-mailq')).toMatchObject({
      reply: null,
      replyDismissed: true,
    });
    await c.post(path, { needed: true });
    expect((await inbox(c)).threads[0].reply).not.toBeNull();
    await c.post(path, { needed: false });
    gmail.mails.push(mail('mailq2', 'Alors, tu peux ?', { thread: 't-mailq', date: now }));
    expect((await resync(c)).threads[0]).toMatchObject({ id: 't-mailq', replyDismissed: false });
    expect((await c.post('/api/gmail/threads/inconnu/reply', { needed: false })).status).toBe(404);
  });

  it('disparaît une fois la réponse envoyée', async () => {
    const c = await connected();
    await inbox(c);
    gmail.mails.push(
      mail('mailr', 'Le voilà.', { thread: 't-mailq', labels: ['SENT'], date: now }),
    );
    expect((await resync(c)).threads.every((t: any) => t.reply === null)).toBe(true);
  });
});

describe('IA reliée', () => {
  it.each(Object.keys(HOSTS) as AiKeyedProvider[])(
    '%s : clé vérifiée, analyse, avis',
    async (p) => {
      const c = await connected(p);
      expect((await c.get('/api/ai')).body.settings).toEqual({
        provider: p,
        model: DEFAULTS[p],
        status: 'ok',
      });
      answer = (mails) =>
        mails.map((m) => ({
          index: m.index,
          needsReply: m.from.includes('maili'),
          minutes: 5,
          dueDate: '',
        }));
      expect((await inbox(c)).analysisPending).toBe(true);
      const list = await analyze(c);
      // L'avis de l'IA remplace les règles ; la lettre d'information ne lui est jamais transmise.
      expect(list.threads[0]).toMatchObject({
        id: 't-maili',
        reply: { source: 'ai', minutes: 5, dueDate: null },
      });
      expect(list.threads.filter((t: any) => t.reply)).toHaveLength(1);
      expect(list.analysisPending).toBe(false);
      expect(aiCalls()).toHaveLength(1);
      expect(aiCalls()[0]!.body).not.toContain('mailn');
      // Un mail n'est analysé qu'une fois.
      await analyze(c);
      expect(aiCalls()).toHaveLength(1);
    },
  );

  it('trie par date limite, borne les valeurs et ignore les dates impossibles', async () => {
    gmail.mails = ['a', 'b', 'c'].map((x, i) =>
      mail(`mail${x}`, 'Texte', { date: now - i * 1000 }),
    );
    const due = new Date(now + 3 * 86400_000).toISOString().slice(0, 10);
    const c = await connected('anthropic');
    await inbox(c);
    answer = (mails) =>
      mails.map((m) => ({
        index: m.index,
        needsReply: true,
        minutes: 9999,
        dueDate: m.from.includes('mailc') ? due : m.from.includes('maila') ? '2026-02-31' : 'x',
      }));
    const list = await analyze(c);
    expect(ids(list)).toEqual(['t-mailc', 't-maila', 't-mailb']);
    expect(list.threads.map((t: any) => t.reply)).toEqual([
      { source: 'ai', minutes: 240, dueDate: due },
      { source: 'ai', minutes: 240, dueDate: null },
      { source: 'ai', minutes: 240, dueDate: null },
    ]);
  });

  it('limite le texte transmis et le nombre de mails par passage', async () => {
    gmail.mails = Array.from({ length: 7 }, (_, i) =>
      mail(`mailz${i}`, 'a'.repeat(5000), { date: now - i * 1000 }),
    );
    const c = await connected('mistral');
    await inbox(c);
    const seen: number[] = [];
    answer = (mails) => {
      seen.push(...mails.map((m) => m.text.length));
      return mails.map((m) => ({ index: m.index, needsReply: false, minutes: 0, dueDate: '' }));
    };
    expect((await analyze(c)).analysisPending).toBe(true);
    expect(seen).toEqual([2000, 2000, 2000, 2000, 2000]);
    expect((await analyze(c)).analysisPending).toBe(false);
    expect(seen).toHaveLength(7);
  });

  it('réponse illisible : les règles s’appliquent, sans renvoyer les mails', async () => {
    const c = await connected('openai');
    await inbox(c);
    answer = () => '{"mails": [{"index": 0}]}';
    expect((await analyze(c)).threads[0]).toMatchObject({
      id: 't-mailq',
      reply: { source: 'rules' },
    });
    await analyze(c);
    expect(aiCalls()).toHaveLength(1);
  });

  it.each([
    [401, 'invalid_key'],
    [429, 'quota'],
    [500, 'error'],
  ])('erreur %i : analyse suspendue (%s), règles conservées', async (status, expected) => {
    const c = await connected('openai');
    await inbox(c);
    failure = () => new Response(`{"error":"${KEY}"}`, { status });
    const list = await analyze(c);
    expect(list.threads[0].reply.source).toBe('rules');
    expect(list.analysisPending).toBe(false);
    expect((await c.get('/api/ai')).body.settings.status).toBe(expected);
    await analyze(c);
    expect(aiCalls()).toHaveLength(1);
    const logs = await env.DB.prepare('SELECT * FROM logs').all();
    expect(JSON.stringify(logs.results)).toContain('mail_analysis_error');
    expect(JSON.stringify(logs.results)).not.toContain(KEY);
    expect(JSON.stringify(logs.results)).not.toContain('envoyer le plan');
  });

  it('refuse une clé rejetée, sans l’enregistrer', async () => {
    const c = await connected();
    failure = () =>
      new Response('{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}', { status: 400 });
    const res = await c.put('/api/ai', { provider: 'gemini', apiKey: KEY });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('ai_invalid_key');
    expect((await c.get('/api/ai')).body.settings).toBeNull();
  });

  it('chiffre la clé, ne la renvoie jamais et l’isole par utilisateur', async () => {
    const c = await connected('anthropic');
    const row = await env.DB.prepare('SELECT * FROM ai_settings').first();
    expect(JSON.stringify(row)).not.toContain(KEY);
    expect(JSON.stringify((await c.get('/api/ai')).body)).not.toContain(KEY);
    const other = await registerUser('autre');
    expect((await other.get('/api/ai')).body.settings).toBeNull();
    expect((await other.get('/api/ai/models')).status).toBe(404);
    await other.del('/api/ai');
    expect((await c.get('/api/ai')).body.settings).not.toBeNull();
  });

  it('change de modèle parmi ceux du fournisseur', async () => {
    const c = await connected('anthropic');
    expect((await c.get('/api/ai/models')).body.models).toHaveLength(3);
    expect((await c.patch('/api/ai', { model: 'inconnu' })).status).toBe(400);
    const res = await c.patch('/api/ai', { model: 'claude-opus-5-6' });
    expect(res.body.settings.model).toBe('claude-opus-5-6');
  });

  it('supprime la clé et les avis, en gardant « Pas de réponse à donner »', async () => {
    const c = await connected('anthropic');
    await inbox(c);
    await analyze(c);
    expect((await inbox(c)).threads.every((t: any) => t.reply === null)).toBe(true);
    await c.post('/api/gmail/threads/t-maili/reply', { needed: false });
    await c.del('/api/ai');
    const list = await inbox(c);
    expect(list.threads[0]).toMatchObject({ id: 't-mailq', reply: { source: 'rules' } });
    expect(list.threads.find((t: any) => t.id === 't-maili').replyDismissed).toBe(true);
  });

  it('efface les avis à la révocation de Google', async () => {
    const c = await connected('anthropic');
    await inbox(c);
    await analyze(c);
    await c.post('/api/google/revoke');
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM gmail_replies').first<{
      n: number;
    }>();
    expect(row!.n).toBe(0);
  });

  it('le cron analyse un utilisateur à la fois', async () => {
    const c = await connected('anthropic');
    await inbox(c);
    await runScheduled({ cron: CRON_AI, scheduledTime: now } as ScheduledController, env);
    expect(aiCalls()).toHaveLength(1);
    const { results } = await env.DB.prepare('SELECT * FROM gmail_replies WHERE user_id = ?')
      .bind(await userIdOf('admin'))
      .all();
    expect(results).toHaveLength(2);
  });
});

describe('IA sans clé, appelée par le navigateur', () => {
  const keyless = async () => {
    const c = await connected();
    const res = await c.put('/api/ai', { provider: 'ovh' });
    expect(res.body.settings).toEqual({ provider: 'ovh', model: AI_KEYLESS_MODEL, status: 'ok' });
    await inbox(c);
    return c;
  };
  const next = async (c: Client) => (await c.post('/api/gmail/replies/keyless')).body.mails;
  const reply = async (c: Client, answers: object[], error?: string) =>
    (await c.post('/api/gmail/replies/keyless/answers', { answers, error })).body.list;
  const no = { needsReply: false, minutes: 0, dueDate: '' };

  it('mails préparés et avis enregistrés en deux requêtes, sans appel de l’API au fournisseur', async () => {
    const c = await keyless();
    expect(await inbox(c)).toMatchObject({ analysisPending: false, keylessPending: true });
    const mails = await next(c);
    expect(mails.map((m: any) => m.id)).toEqual(['maili', 'mailq']);
    expect(JSON.parse(mails[0].messages[1].content)).toMatchObject({
      from: 'Auteur maili',
      subject: 'Objet maili',
      text: 'Le cours est en salle 12.',
    });
    // Réservés : une autre page ouverte n'analyse pas les mêmes mails.
    expect(await next(c)).toEqual([]);
    expect((await inbox(c)).keylessPending).toBeUndefined();
    const list = await reply(c, [
      { id: 'maili', answer: { needsReply: true, minutes: 9999, dueDate: '2026-02-31' } },
      { id: 'mailq', answer: no },
    ]);
    expect(list.threads[0]).toMatchObject({
      id: 't-maili',
      reply: { source: 'ai', minutes: 240, dueDate: null },
    });
    expect(list.threads.filter((t: any) => t.reply)).toHaveLength(1);
    expect(list.keylessPending).toBeUndefined();
    expect(mock.calls.some((call) => call.url.hostname.includes('ovh'))).toBe(false);
  });

  it('quatre mails par groupe ; ceux restés sans avis sont proposés de nouveau', async () => {
    gmail.mails = Array.from({ length: 6 }, (_, i) =>
      mail(`mailz${i}`, 'Texte', { date: now - i * 1000 }),
    );
    const c = await keyless();
    expect(await next(c)).toHaveLength(4);
    expect((await reply(c, [{ id: 'mailz0', answer: no }])).keylessPending).toBe(true);
    expect((await next(c)).map((m: any) => m.id)).toEqual(['mailz1', 'mailz2', 'mailz3', 'mailz4']);
  });

  it('requête dans la limite d’OVHcloud, même avec un long mail à échapper', async () => {
    gmail.mails = [mail('maillong', '"é"\n'.repeat(2000), { subject: 'x'.repeat(500) })];
    const c = await keyless();
    const [{ messages }] = await next(c);
    const size = messages.reduce((n: number, m: any) => n + m.content.length, 0);
    expect(size).toBeLessThanOrEqual(970);
    expect(size).toBeGreaterThan(900);
    expect(JSON.parse(messages[1].content).text).toMatch(/^"é"/);
  });

  it('réponse illisible : règles gardées, mail non renvoyé', async () => {
    const c = await keyless();
    await next(c);
    const list = await reply(c, [{ id: 'mailq' }, { id: 'maili', answer: { needsReply: 'oui' } }]);
    expect(list.keylessPending).toBeUndefined();
    expect(list.threads[0]).toMatchObject({ id: 't-mailq', reply: { source: 'rules' } });
    expect(await next(c)).toEqual([]);
  });

  it.each([
    ['quota', 'quota'],
    ['unavailable', 'error'],
  ])('%s : avis déjà obtenus gardés, analyse en pause', async (error, status) => {
    const c = await keyless();
    await next(c);
    const yes = { ...no, needsReply: true, minutes: 5 };
    const list = await reply(c, [{ id: 'maili', answer: yes }], error);
    expect(list.threads.find((t: any) => t.id === 't-maili').reply.source).toBe('ai');
    expect(list.keylessPending).toBeUndefined();
    expect((await c.get('/api/ai')).body.settings.status).toBe(status);
    expect(await next(c)).toEqual([]);
  });

  it('ni le cron ni l’analyse par l’API ne la touchent, et inversement', async () => {
    const c = await keyless();
    await runScheduled({ cron: CRON_AI, scheduledTime: now } as ScheduledController, env);
    await analyze(c);
    expect(aiCalls()).toHaveLength(0);
    expect((await c.get('/api/ai/models')).status).toBe(404);
    await c.put('/api/ai', { provider: 'openai', apiKey: KEY });
    expect(await next(c)).toEqual([]);
    const list = await reply(c, [{ id: 'maili', answer: { ...no, needsReply: true } }]);
    expect(list.threads.every((t: any) => t.reply?.source !== 'ai')).toBe(true);
  });

  it('un avis ne s’enregistre que sur ses propres mails', async () => {
    const c = await keyless();
    await reply(c, [{ id: 'inconnu', answer: { ...no, needsReply: true } }]);
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM gmail_replies').first<any>();
    expect(row.n).toBe(0);
  });

  it('les autres fournisseurs exigent toujours une clé', async () => {
    const c = await connected();
    expect((await c.put('/api/ai', { provider: 'openai' })).status).toBe(400);
  });
});

describe('texte transmis à l’IA', () => {
  it('retire le HTML, les styles et le message cité', () => {
    const html =
      '<style>p{color:red}</style><p>Bonjour,</p><p>L&#39;heure&nbsp;?</p><p>Le 3 nov. 2026 à 10:00, Moi a écrit :</p><blockquote>secret</blockquote>';
    expect(mailText({ text: null, html })).toBe("Bonjour,\nL'heure ?");
    expect(mailText({ text: 'Oui\n> cité', html: null })).toBe('Oui');
  });
});
