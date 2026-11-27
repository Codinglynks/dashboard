import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin, connectGoogle, registerUser, resetDb, userIdOf } from './helpers';
import {
  compose,
  gmailHandler,
  googleOAuthHandler,
  installFetchMock,
  newGmailState,
  newGoogleState,
  SCOPE,
  type GmailMockState,
  type GoogleMockState,
} from './mocks';

let google: GoogleMockState;
let gmail: GmailMockState;
let mock: ReturnType<typeof installFetchMock>;

const now = Date.now();
const mails = () => [
  {
    id: 'mail0001',
    from: 'Prof Martin <martin@ecole.fr>',
    subject: 'Contrôle vendredi',
    date: now - 1000,
    unread: true,
    body: 'Corps secret du mail 1',
  },
  {
    id: 'mail0002',
    from: 'banque@example.com',
    subject: 'Relevé',
    date: now - 5000,
    unread: false,
    body: 'Corps secret du mail 2',
  },
  {
    id: 'mail0003',
    from: 'Amie <amie@example.com>',
    subject: 'Ciné ?',
    date: now - 9000,
    unread: true,
    body: 'Corps secret du mail 3',
  },
];

beforeEach(async () => {
  await resetDb();
  google = newGoogleState({ grantedScope: `openid email profile ${SCOPE.gmailReadonly}` });
  gmail = newGmailState(mails());
  mock = installFetchMock(compose(googleOAuthHandler(google), gmailHandler(gmail)));
});
afterEach(() => mock.restore());

const gmailCalls = () => mock.calls.filter((c) => c.url.origin === 'https://gmail.googleapis.com');
const msgGets = () =>
  gmailCalls().filter((c) => /\/messages\/[^/]+$/.test(c.url.pathname) && c.method === 'GET');

describe('Gmail', () => {
  it('exige la connexion Gmail', async () => {
    const c = await bootstrapAdmin('admin');
    const res = await c.get('/api/gmail/messages');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('google_not_connected');
  });

  it('liste via messages.list + messages.get(format=metadata), sans jamais lire ni stocker les corps', async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'gmail');
    const res = await c.get('/api/gmail/messages');
    expect(res.status).toBe(200);
    expect(res.body.messages.map((m: any) => m.id)).toEqual(['mail0001', 'mail0002', 'mail0003']);
    expect(res.body.messages[0]).toMatchObject({
      fromName: 'Prof Martin',
      fromAddr: 'martin@ecole.fr',
      subject: 'Contrôle vendredi',
      unread: true,
    });
    expect(res.body.unreadTotal).toBe(2);

    expect(msgGets().length).toBe(3);
    expect(msgGets().every((g) => g.url.searchParams.get('format') === 'metadata')).toBe(true);

    // Aucun corps en base.
    const dump = JSON.stringify(
      (await env.DB.prepare('SELECT * FROM gmail_messages').all()).results,
    );
    expect(dump).not.toContain('Corps secret');
    expect(
      Object.keys((await env.DB.prepare('SELECT * FROM gmail_messages').first()) ?? {}),
    ).not.toContain('body');

    const unread = await c.get('/api/gmail/messages?unread=1');
    expect(unread.body.messages.map((m: any) => m.id)).toEqual(['mail0001', 'mail0003']);
  });

  it("charge le corps (format=full) uniquement à l'ouverture, en texte, sans le stocker", async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'gmail');
    await c.get('/api/gmail/messages');
    const before = msgGets().length;
    const res = await c.get('/api/gmail/messages/mail0001');
    expect(res.status).toBe(200);
    expect(res.body.text).toBe('Corps secret du mail 1');
    expect(msgGets().length).toBe(before + 1);
    expect(msgGets().at(-1)!.url.searchParams.get('format')).toBe('full');
    const dump = JSON.stringify([
      (await env.DB.prepare('SELECT * FROM gmail_messages').all()).results,
      (await env.DB.prepare('SELECT * FROM logs').all()).results,
    ]);
    expect(dump).not.toContain('Corps secret');
    expect((await c.get('/api/gmail/messages/introuvable1')).status).toBe(404);
    expect((await c.get('/api/gmail/messages/..%2Fevil')).status).toBeGreaterThanOrEqual(400);
  });

  it('synchronise ensuite de façon incrémentale avec history.list (historyId stocké)', async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'gmail');
    await c.get('/api/gmail/messages');
    const uid = await userIdOf('admin');
    const state1 = await env.DB.prepare(
      "SELECT cursor FROM sync_state WHERE user_id = ? AND kind = 'gmail'",
    )
      .bind(uid)
      .first<any>();
    expect(state1.cursor).toBe('1000');

    // Un nouveau mail arrive, un autre est lu.
    gmail.mails.unshift({
      id: 'mail0004',
      from: 'x@example.com',
      subject: 'Nouveau',
      date: now + 1000,
      unread: true,
      body: 'nouveau corps',
    });
    gmail.historyId = 1010;
    gmail.history = [
      { messagesAdded: [{ message: { id: 'mail0004', labelIds: ['INBOX', 'UNREAD'] } }] },
      { labelsRemoved: [{ message: { id: 'mail0001' }, labelIds: ['UNREAD'] }] },
    ];
    mock.calls.length = 0;
    gmail.mails[1]!.unread = false; // mail0001 lu
    const res = await c.post('/api/gmail/sync');
    expect(res.body.mode).toBe('incremental');
    expect(gmailCalls().some((g) => g.url.pathname.endsWith('/history'))).toBe(true);
    expect(
      gmailCalls().some((g) => g.url.pathname.endsWith('/messages') && g.method === 'GET'),
    ).toBe(false); // pas de messages.list
    expect(msgGets()).toHaveLength(1); // seulement le nouveau mail

    const list = await c.get('/api/gmail/messages');
    expect(list.body.messages.map((m: any) => [m.id, m.unread])).toEqual([
      ['mail0004', true],
      ['mail0001', false],
      ['mail0002', false],
      ['mail0003', true],
    ]);
    const state2 = await env.DB.prepare(
      "SELECT cursor FROM sync_state WHERE user_id = ? AND kind = 'gmail'",
    )
      .bind(uid)
      .first<any>();
    expect(state2.cursor).toBe('1010');
  });

  it("refait une synchro complète quand l'historique a expiré", async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'gmail');
    await c.get('/api/gmail/messages');
    gmail.historyExpired = true;
    gmail.historyId = 2000;
    const res = await c.post('/api/gmail/sync');
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('full');
    const uid = await userIdOf('admin');
    const st = await env.DB.prepare(
      "SELECT cursor FROM sync_state WHERE user_id = ? AND kind = 'gmail'",
    )
      .bind(uid)
      .first<any>();
    expect(st.cursor).toBe('2000');
  });

  it('transforme un mail en tâche liée, sans doublon', async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'gmail');
    const first = await c.post('/api/gmail/messages/mail0001/task');
    expect(first.status).toBe(201);
    expect(first.body.task).toMatchObject({
      title: 'Contrôle vendredi',
      source: 'gmail',
      description: 'Mail de Prof Martin',
      sourceUrl: 'https://mail.google.com/mail/u/0/#inbox/mail0001',
    });
    const again = await c.post('/api/gmail/messages/mail0001/task');
    expect(again.status).toBe(200);
    expect(again.body.created).toBe(false);
    expect(again.body.task.id).toBe(first.body.task.id);
    expect((await c.get('/api/tasks')).body.tasks).toHaveLength(1);
  });

  it("n'envoie qu'avec le scope gmail.send, activé séparément", async () => {
    const c = await bootstrapAdmin('admin');
    await connectGoogle(c, 'gmail');
    const refused = await c.post('/api/gmail/send', {
      to: 'a@example.com',
      subject: 'Salut',
      body: 'Hello',
    });
    expect(refused.status).toBe(409);
    expect(gmail.sent).toHaveLength(0);

    google.grantedScope = `openid email profile ${SCOPE.gmailReadonly} ${SCOPE.gmailSend}`;
    await connectGoogle(c, 'gmail_send');
    const ok = await c.post('/api/gmail/send', {
      to: 'a@example.com',
      subject: 'Été\r\nBcc: evil@example.com',
      body: 'Bonjour',
    });
    expect(ok.status).toBe(201);
    expect(gmail.sent).toHaveLength(1);
    const raw = atob(gmail.sent[0].raw.replace(/-/g, '+').replace(/_/g, '/'));
    expect(raw).toContain('To: a@example.com');
    expect(raw).not.toMatch(/\r\nBcc:/); // pas d'injection d'en-tête
    const logs = JSON.stringify(
      (await env.DB.prepare("SELECT * FROM logs WHERE event = 'gmail_sent'").all()).results,
    );
    expect(logs).not.toContain('a@example.com');
    expect(
      (await c.post('/api/gmail/send', { to: 'pas-un-mail', subject: 's', body: 'b' })).status,
    ).toBe(400);
  });

  it("isole le cache et l'accès aux mails entre utilisateurs", async () => {
    const alice = await bootstrapAdmin('alice');
    const bob = await registerUser('bob', '198.51.100.230');
    await connectGoogle(alice, 'gmail');
    await alice.get('/api/gmail/messages');
    expect((await bob.get('/api/gmail/messages')).status).toBe(409);
    expect((await bob.get('/api/gmail/messages/mail0001')).status).toBe(409);
    expect((await bob.post('/api/gmail/messages/mail0001/task')).status).toBe(409);
    const rows = await env.DB.prepare('SELECT DISTINCT user_id FROM gmail_messages').all();
    expect(rows.results).toHaveLength(1);
  });
});
