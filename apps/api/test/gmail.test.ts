import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encryptJson } from '../src/lib/crypto';
import { isAllowedImageUrl } from '../src/services/mail-html';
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
  type GoogleMockState,
  type MockMail,
} from './mocks';

let google: GoogleMockState;
let gmail: GmailMockState;
let mock: ReturnType<typeof installFetchMock>;

const now = Date.now();
const mails = (): MockMail[] => [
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
    labels: ['INBOX', 'Label_1'],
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
/** Réponse envoyée par l'utilisateur dans le fil de mail0003. */
const reply = (): MockMail => ({
  id: 'mail0009',
  thread: 't-mail0003',
  from: 'Moi <moi@example.com>',
  to: '"Dupré, Amie" <amie@example.com>, autre@example.com',
  subject: 'Re: Ciné ?',
  date: now - 8000,
  unread: false,
  labels: ['SENT'],
  body: 'Corps secret de ma réponse',
});
const archived = (): MockMail => ({
  id: 'mail0010',
  from: 'Vieux <vieux@example.com>',
  subject: 'Archivé',
  date: now - 90_000,
  unread: false,
  labels: ['Label_1'],
  body: 'Corps secret archivé',
});

beforeEach(async () => {
  await resetDb();
  google = newGoogleState({ grantedScope: `openid email profile ${SCOPE.gmailReadonly}` });
  gmail = newGmailState(mails());
  gmail.labels = [
    { id: 'INBOX', name: 'INBOX', type: 'system' },
    { id: 'Label_1', name: 'Lycée', type: 'user' },
    { id: 'Label_2', name: 'Basket', type: 'user' },
    { id: 'Label_3', name: 'Masqué', type: 'user', labelListVisibility: 'labelHide' },
  ];
  mock = installFetchMock(compose(googleOAuthHandler(google), gmailHandler(gmail)));
});
afterEach(() => mock.restore());

const gmailCalls = () => mock.calls.filter((c) => c.url.origin === 'https://gmail.googleapis.com');
const threadGets = () => gmailCalls().filter((c) => /\/threads\/[^/]+$/.test(c.url.pathname));
const threadIds = (res: { body: any }) => res.body.list.threads.map((t: any) => t.id);
const list = async (c: Client, label = 'INBOX') =>
  threadIds(await c.get(`/api/gmail/threads?label=${label}`));

async function connected(...features: ('gmail_send' | 'gmail_modify')[]): Promise<Client> {
  const c = await bootstrapAdmin('admin');
  await connectGoogle(c, 'gmail');
  for (const f of features) {
    google.grantedScope += ` ${f === 'gmail_send' ? SCOPE.gmailSend : SCOPE.gmailModify}`;
    await connectGoogle(c, f);
  }
  return c;
}

async function cursor(): Promise<string | null> {
  const row = await env.DB.prepare(
    "SELECT cursor FROM sync_state WHERE user_id = ? AND kind = 'gmail'",
  )
    .bind(await userIdOf('admin'))
    .first<{ cursor: string | null }>();
  return row!.cursor;
}
const makeStale = () => env.DB.prepare("UPDATE sync_state SET last_sync_at = '2020-01-01'").run();

describe('Gmail : conversations et libellés', () => {
  it('exige la connexion Gmail', async () => {
    const c = await bootstrapAdmin('admin');
    const res = await c.get('/api/gmail/threads');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('google_not_connected');
  });

  it('regroupe les messages par conversation, sans jamais demander ni stocker les corps', async () => {
    gmail.mails.push(reply());
    gmail.mails[0]!.files = [{ name: 'sujet.pdf', content: 'contenu du fichier' }];
    const c = await connected();
    const res = await c.get('/api/gmail/threads');
    expect(res.status).toBe(200);
    expect(res.body.list.threads).toMatchObject([
      {
        id: 't-mail0001',
        author: 'Prof Martin',
        subject: 'Contrôle vendredi',
        unread: true,
        messageCount: 1,
        hasAttachments: true,
      },
      { id: 't-mail0002', author: 'banque@example.com', unread: false, hasAttachments: false },
      { id: 't-mail0003', author: 'Amie', subject: 'Ciné ?', messageCount: 2, unread: true },
    ]);
    expect(threadGets()).toHaveLength(3);
    for (const g of threadGets()) {
      expect(g.url.searchParams.get('fields')).toBeTruthy();
      expect(g.url.searchParams.get('fields')).not.toMatch(/body/);
    }
    const dump = JSON.stringify(
      (await env.DB.prepare('SELECT * FROM gmail_messages').all()).results,
    );
    expect(dump).toContain('mail0009');
    expect(dump).not.toContain('Corps secret');
  });

  it('liste les libellés et les conversations de chaque dossier', async () => {
    gmail.mails.push(reply(), archived());
    const c = await connected();
    const labels = await c.get('/api/gmail/threads');
    expect(labels.body.labels.map((l: any) => [l.id, l.name, l.kind])).toEqual([
      ['INBOX', 'Boîte de réception', 'inbox'],
      ['SENT', 'Envoyés', 'sent'],
      ['ARCHIVE', 'Archivés', 'archive'],
      ['TRASH', 'Corbeille', 'trash'],
      ['Label_2', 'Basket', 'user'],
      ['Label_1', 'Lycée', 'user'],
    ]);
    expect(await list(c)).toEqual(['t-mail0001', 't-mail0002', 't-mail0003']);
    expect(await list(c, 'Label_1')).toEqual(['t-mail0002', 't-mail0010']);
    expect(await list(c, 'Label_2')).toEqual([]);
    expect(await list(c, 'ARCHIVE')).toEqual(['t-mail0010']);
    const sent = await c.get('/api/gmail/threads?label=SENT');
    expect(sent.body.list.threads).toMatchObject([{ id: 't-mail0003', author: 'Dupré, Amie' }]);
    expect((await c.get('/api/gmail/threads?label=Inconnu')).status).toBe(404);

    // Un libellé déjà lu il y a moins de 5 min est servi depuis le cache.
    mock.calls.length = 0;
    await list(c, 'Label_1');
    expect(gmailCalls()).toHaveLength(0);
  });

  it('un mail mis à la corbeille n’apparaît que dans celle-ci, un brouillon nulle part', async () => {
    gmail.mails[0]!.labels = ['TRASH'];
    gmail.mails.push({ ...reply(), id: 'mail0011', labels: ['DRAFT'] });
    const c = await connected();
    const res = await c.get('/api/gmail/threads');
    expect(threadIds(res)).toEqual(['t-mail0002', 't-mail0003']);
    expect(res.body.list.threads[1].messageCount).toBe(1);
    expect(await list(c, 'ARCHIVE')).toEqual([]);
    expect(await list(c, 'TRASH')).toEqual(['t-mail0001']);
  });

  it('une conversation en partie à la corbeille est séparée entre les deux dossiers', async () => {
    gmail.mails.push({ ...reply(), labels: ['TRASH', 'SENT'] });
    const c = await connected();
    expect((await c.get('/api/gmail/threads')).body.list.threads[2].messageCount).toBe(1);
    expect(await list(c, 'SENT')).toEqual([]);
    expect(await list(c, 'TRASH')).toEqual(['t-mail0003']);
    const opened = async (query: string) =>
      (await c.get(`/api/gmail/threads/t-mail0003${query}`)).body.messages.map((m: any) => m.id);
    expect(await opened('')).toEqual(['mail0003']);
    expect(await opened('?label=TRASH')).toEqual(['mail0009']);
  });
});

describe('Gmail : synchronisation', () => {
  it('applique ensuite les changements avec history.list (nouveau mail, lu, archivé ailleurs)', async () => {
    const c = await connected();
    await list(c);
    expect(await cursor()).toBe('1000');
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
      { messagesAdded: [{ message: { id: 'mail0004', threadId: 't-mail0004' } }] },
      {
        labelsRemoved: [
          { message: { id: 'mail0001', threadId: 't-mail0001' }, labelIds: ['UNREAD'] },
        ],
      },
      {
        labelsRemoved: [
          { message: { id: 'mail0003', threadId: 't-mail0003' }, labelIds: ['INBOX'] },
        ],
      },
    ];
    await makeStale();
    mock.calls.length = 0;
    const res = await c.get('/api/gmail/threads');
    expect(res.body.list.threads.map((t: any) => [t.id, t.unread])).toEqual([
      ['t-mail0004', true],
      ['t-mail0001', false],
      ['t-mail0002', false],
    ]);
    expect(threadGets()).toHaveLength(1); // seulement la nouvelle conversation
    expect(await cursor()).toBe('1010');
  });

  it('refait une synchro complète quand l’historique a expiré ou touche trop de conversations', async () => {
    const c = await connected();
    await list(c);
    gmail.historyExpired = true;
    gmail.historyId = 2000;
    await makeStale();
    await list(c);
    expect(await cursor()).toBe('2000');

    gmail.historyExpired = false;
    gmail.historyId = 3000;
    gmail.history = [
      {
        messagesAdded: Array.from({ length: 13 }, (_, i) => ({
          message: { id: `new-${i}`, threadId: `t-new-${i}` },
        })),
      },
    ];
    await makeStale();
    mock.calls.length = 0;
    expect(await list(c)).toHaveLength(3);
    expect(gmailCalls().some((g) => g.url.pathname.endsWith('/threads'))).toBe(true);
    expect(await cursor()).toBe('3000');
  });

  it('le bouton Synchroniser interroge Google même si le cache est récent', async () => {
    const c = await connected();
    await list(c);
    // Changements invisibles dans l'historique : seule une relecture directe les trouve.
    gmail.mails.splice(1, 1);
    gmail.mails.push({ ...archived(), id: 'mail0012', labels: ['INBOX'], subject: 'Direct' });
    gmail.labels.push({ id: 'Label_4', name: 'Nouveau libellé', type: 'user' });
    expect(await list(c)).toHaveLength(3); // cache

    mock.calls.length = 0;
    const res = await c.post('/api/gmail/sync', { label: 'INBOX' });
    expect(res.status).toBe(200);
    expect(gmailCalls().some((g) => g.url.pathname.endsWith('/threads'))).toBe(true);
    expect(res.body.list.threads.map((t: any) => t.id)).toEqual([
      't-mail0001',
      't-mail0003',
      't-mail0012',
    ]);
    expect(res.body.labels.map((l: any) => l.id)).toContain('Label_4');
    expect(await cursor()).toBe('1000'); // l'historique reste à appliquer

    const label = await c.post('/api/gmail/sync', { label: 'Label_1' });
    expect(label.body.list).toMatchObject({ label: 'Label_1', threads: [] });
    expect((await c.post('/api/gmail/sync', { label: 'Inconnu' })).status).toBe(404);
  });

  it('un compte détaché pendant la synchro : ni mails ni libellés enregistrés', async () => {
    const c = await bootstrapAdmin();
    await connectGoogle(c, 'gmail');
    const userId = await userIdOf('admin');
    mock.restore();
    mock = installFetchMock(
      compose(
        async (call) => {
          if (call.url.pathname.endsWith('/profile')) {
            await env.DB.prepare("DELETE FROM identities WHERE user_id = ? AND provider = 'google'")
              .bind(userId)
              .run();
          }
          return undefined;
        },
        googleOAuthHandler(google),
        gmailHandler(gmail),
      ),
    );
    await c.post('/api/gmail/sync', {});
    for (const table of ['gmail_messages', 'gmail_labels']) {
      expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first('n')).toBe(0);
    }
  });

  it('signale une connexion Google révoquée lors d’une synchro', async () => {
    const c = await connected();
    await list(c);
    google.refreshError = 'invalid_grant';
    const base = gmailHandler(gmail);
    mock.restore();
    mock = installFetchMock(
      compose(googleOAuthHandler(google), (call) =>
        call.url.origin === 'https://gmail.googleapis.com'
          ? new Response('{}', { status: 401 })
          : base(call),
      ),
    );
    const res = await c.post('/api/gmail/sync');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('google_reauth_required');
  });
});

describe('Gmail : lecture', () => {
  it('charge la conversation entière à l’ouverture, sans la stocker', async () => {
    gmail.mails.push(reply());
    const c = await connected();
    await list(c);
    const res = await c.get('/api/gmail/threads/t-mail0003');
    expect(res.status).toBe(200);
    expect(res.body.subject).toBe('Ciné ?');
    expect(res.body.messages.map((m: any) => [m.id, m.sent, m.unread])).toEqual([
      ['mail0003', false, true],
      ['mail0009', true, false],
    ]);
    expect(res.body.messages[0].html).toContain('Corps secret du mail 3');
    const dump = JSON.stringify([
      (await env.DB.prepare('SELECT * FROM gmail_messages').all()).results,
      (await env.DB.prepare('SELECT * FROM logs').all()).results,
    ]);
    expect(dump).not.toContain('Corps secret');
    expect((await c.get('/api/gmail/threads/introuvable1')).status).toBe(404);
    expect((await c.get('/api/gmail/threads/..%2Fevil')).status).toBeGreaterThanOrEqual(400);
  });

  it('le texte brut est échappé', async () => {
    gmail.mails[0]!.body = '<img src=x onerror=alert(1)> 1 < 2';
    const c = await connected();
    const { html } = (await c.get('/api/gmail/threads/t-mail0001')).body.messages[0];
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; 1 &lt; 2');
  });

  it('images : une entité n’est décodée qu’une fois', async () => {
    gmail.mails[0]!.html = '<img src="https://cdn.example.org/a.png?q=&amp;quot;">';
    const c = await connected();
    const [m] = (await c.get('/api/gmail/threads/t-mail0001')).body.messages;
    const image = /src="(\/api\/gmail\/image[^"]+)"/.exec(m.html)![1]!;
    mock.restore();
    const urls: string[] = [];
    mock = installFetchMock((call) => {
      urls.push(call.url.href);
      return new Response('IMAGE', { headers: { 'Content-Type': 'image/png' } });
    });
    expect((await c.raw('GET', image)).status).toBe(200);
    expect(urls).toEqual(['https://cdn.example.org/a.png?q=&quot;']);
  });

  it('images : relais pour les distantes, pièce jointe pour les intégrées, pixels retirés', async () => {
    gmail.mails[0]!.html =
      '<p>Bonjour</p><img src="https://cdn.example.org/a.png?x=1&amp;y=2" srcset="https://cdn.example.org/b.png 2x">' +
      '<img src="https://track.example.org/p.gif" width="1" height="1"><img src="cid:logo@x"><img src="/api/auth/session">';
    gmail.mails[0]!.files = [
      { name: 'logo.png', content: 'PNG', mimeType: 'image/png', contentId: 'logo@x' },
      { name: 'sujet.pdf', content: 'un contenu accentué é' },
    ];
    const c = await connected();
    const [m] = (await c.get('/api/gmail/threads/t-mail0001')).body.messages;
    expect(m.html).not.toMatch(/example\.org|srcset|auth\/session/);
    expect(m.attachments).toMatchObject([{ partId: '3', name: 'sujet.pdf' }]);

    const logo = /src="(\/api\/gmail\/messages\/[^"]+)"/.exec(m.html)![1]!;
    const inline = await c.raw('GET', logo);
    expect(inline.headers.get('Content-Type')).toBe('image/png');
    expect(await inline.text()).toBe('PNG');

    const image = /src="(\/api\/gmail\/image[^"]+)"/.exec(m.html)![1]!;
    mock.restore();
    mock = installFetchMock((call) =>
      call.url.href === 'https://cdn.example.org/a.png?x=1&y=2'
        ? new Response('IMAGE', { headers: { 'Content-Type': 'image/png' } })
        : undefined,
    );
    const res = await c.raw('GET', image);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Content-Security-Policy')).toContain('sandbox');
    expect(await res.text()).toBe('IMAGE');
  });

  it('télécharge une pièce jointe sans la laisser interpréter par le navigateur', async () => {
    const content = 'contenu é '.repeat(5000);
    gmail.mails[0]!.files = [{ name: 'page "é".html', content, mimeType: 'text/html' }];
    const c = await connected();
    const res = await c.raw('GET', '/api/gmail/messages/mail0001/attachments/2?inline=1');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="page/);
    expect(await res.text()).toBe(content);
    expect((await c.get('/api/gmail/messages/mail0001/attachments/9')).status).toBe(404);
    expect((await c.get('/api/gmail/messages/mail0001/attachments/x')).status).toBe(400);
  });

  it('le relais d’images refuse jetons étrangers, adresses internes et contenus autres que des images', async () => {
    const c = await connected();
    const userId = await userIdOf('admin');
    const get = async (url: string, over: object = {}) =>
      c.get(
        `/api/gmail/image?t=${encodeURIComponent(
          await encryptJson(env, `gmail-image:${userId}`, {
            kind: 'gmail-image',
            userId,
            url,
            ...over,
          }),
        )}`,
      );
    mock.restore();
    mock = installFetchMock((call) => {
      if (call.url.pathname === '/svg')
        return new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } });
      if (call.url.pathname === '/redirect')
        return new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/x.png' } });
      return new Response('IMG', { headers: { 'Content-Type': 'image/png' } });
    });
    expect((await c.get('/api/gmail/image?t=faux')).status).toBe(400);
    expect((await get('https://a.example.org/x.png', { userId: 'autre' })).status).toBe(400);
    expect((await get('https://a.example.org/x.png', { kind: 'autre' })).status).toBe(400);
    expect((await get('http://169.254.169.254/x.png')).status).toBe(400);
    expect(mock.calls).toHaveLength(0);
    expect((await get('https://a.example.org/redirect')).status).toBe(400);
    expect((await get('https://a.example.org/svg')).status).toBe(502);
  });

  it('isAllowedImageUrl', () => {
    const own = 'https://panel.example.com';
    expect(isAllowedImageUrl('https://cdn.example.org/a.png', own)).toBe(true);
    for (const url of [
      'https://panel.example.com/api/auth/session',
      'http://2130706433/',
      'http://0x7f.1/',
      'http://[::1]/',
      'http://localhost/',
      'http://localhost./',
      'http://service.internal/',
      'http://intranet/',
      'https://cdn.example.org:8443/a.png',
      'https://user:pass@cdn.example.org/a.png',
      'ftp://cdn.example.org/a.png',
      'pas une url',
    ])
      expect(isAllowedImageUrl(url, own), url).toBe(false);
  });
});

describe('Gmail : actions', () => {
  it('modifie les libellés seulement avec gmail.modify, et met le cache à jour', async () => {
    const c = await connected();
    await list(c);
    const archive = { remove: ['INBOX'] };
    const refused = await c.post('/api/gmail/threads/t-mail0001/modify', archive);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('google_not_connected');
    expect(await list(c)).toContain('t-mail0001');

    google.grantedScope += ` ${SCOPE.gmailModify}`;
    await connectGoogle(c, 'gmail_modify');
    expect((await c.post('/api/gmail/threads/t-mail0001/modify', archive)).status).toBe(200);
    expect(gmail.mails[0]!.labels).toEqual([]);
    expect(await list(c)).not.toContain('t-mail0001');
    expect(await list(c, 'ARCHIVE')).toEqual(['t-mail0001']);

    await c.post('/api/gmail/threads/t-mail0001/modify', { add: ['Label_2'] });
    expect(await list(c, 'Label_2')).toEqual(['t-mail0001']);

    for (const add of [['SPAM'], ['Label_9'], []])
      expect((await c.post('/api/gmail/threads/t-mail0001/modify', { add })).status).toBe(400);
    expect((await c.post('/api/gmail/threads/inconnu01/modify', { add: ['INBOX'] })).status).toBe(
      404,
    );
  });

  it('met à la corbeille puis restaure dans la boîte de réception', async () => {
    const c = await connected('gmail_modify');
    await list(c);
    expect(await list(c, 'TRASH')).toEqual([]);
    const url = '/api/gmail/threads/t-mail0001';
    expect((await c.post(`${url}/modify`, { add: ['TRASH'] })).status).toBe(200);
    expect(gmail.mails[0]!.labels).toContain('TRASH');
    expect(await list(c)).not.toContain('t-mail0001');
    expect(await list(c, 'TRASH')).toEqual(['t-mail0001']);
    expect((await c.get(url)).status).toBe(404);
    expect((await c.get(`${url}?label=TRASH`)).status).toBe(200);
    expect((await c.get('/api/dashboard/today')).body.mails.data.messages).toMatchObject([
      { id: 'mail0003' },
    ]);

    await c.post(`${url}/modify`, { add: ['INBOX'], remove: ['TRASH'] });
    expect(gmail.mails[0]!.labels).toEqual(['INBOX']);
    expect(await list(c)).toContain('t-mail0001');
    expect(await list(c, 'TRASH')).toEqual([]);
  });

  it('marquer comme non lu ne touche que le message demandé ; le total du tableau de bord suit', async () => {
    gmail.mails.push({ ...reply(), labels: ['INBOX'], from: 'Amie <amie@example.com>' });
    const c = await connected('gmail_modify');
    await list(c);
    await c.post('/api/gmail/threads/t-mail0003/modify', { remove: ['UNREAD'] });
    expect((await c.get('/api/dashboard/today')).body.mails.data).toMatchObject({
      unreadTotal: 1,
      messages: [{ id: 'mail0001', threadId: 't-mail0001' }],
    });
    await c.post('/api/gmail/threads/t-mail0003/modify', {
      add: ['UNREAD'],
      messageId: 'mail0009',
    });
    expect(gmail.mails.filter((m) => m.unread).map((m) => m.id)).toEqual(['mail0001', 'mail0009']);
  });

  it('transforme un mail en tâche liée, sans doublon', async () => {
    const c = await connected();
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
    const c = await connected();
    const refused = await c.post('/api/gmail/send', {
      to: 'a@example.com',
      subject: 'Salut',
      body: 'Hello',
    });
    expect(refused.status).toBe(409);
    expect(gmail.sent).toHaveLength(0);

    google.grantedScope += ` ${SCOPE.gmailSend}`;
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
    expect(gmail.sent[0].threadId).toBeUndefined();
    const logs = JSON.stringify(
      (await env.DB.prepare("SELECT * FROM logs WHERE event = 'gmail_sent'").all()).results,
    );
    expect(logs).not.toContain('a@example.com');
    expect(
      (await c.post('/api/gmail/send', { to: 'pas-un-mail', subject: 's', body: 'b' })).status,
    ).toBe(400);
  });

  it('une réponse reste dans la conversation', async () => {
    gmail.mails[2]!.headers = [{ name: 'References', value: '<racine@mail.example>' }];
    const c = await connected('gmail_send');
    const res = await c.post('/api/gmail/send', {
      to: 'amie@example.com',
      subject: 'Re: Ciné ?',
      body: 'Oui !',
      replyToMessageId: 'mail0003',
    });
    expect(res.status).toBe(201);
    expect(gmail.sent[0].threadId).toBe('t-mail0003');
    const raw = atob(gmail.sent[0].raw.replace(/-/g, '+').replace(/_/g, '/'));
    expect(raw).toContain('\r\nIn-Reply-To: <mail0003@mail.example>\r\n');
    expect(raw).toContain('\r\nReferences: <racine@mail.example> <mail0003@mail.example>\r\n');
  });

  it("isole le cache et l'accès aux mails entre utilisateurs", async () => {
    const alice = await bootstrapAdmin('alice');
    const bob = await registerUser('bob', '198.51.100.230');
    await connectGoogle(alice, 'gmail');
    await list(alice);
    expect((await bob.get('/api/gmail/threads')).status).toBe(409);
    expect((await bob.get('/api/gmail/threads?label=SENT')).status).toBe(409);
    expect((await bob.get('/api/gmail/threads/t-mail0001')).status).toBe(409);
    expect((await bob.get('/api/gmail/messages/mail0001/attachments/0')).status).toBe(409);
    expect((await bob.post('/api/gmail/messages/mail0001/task')).status).toBe(409);
    for (const table of ['gmail_messages', 'gmail_labels']) {
      const rows = await env.DB.prepare(`SELECT DISTINCT user_id FROM ${table}`).all();
      expect(rows.results).toHaveLength(1);
    }
  });
});
