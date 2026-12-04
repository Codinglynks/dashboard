import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin, Client, resetDb } from './helpers';
import { edHandler, installFetchMock, newEdState, type EdMockState } from './mocks';

let ed: EdMockState;
let mock: ReturnType<typeof installFetchMock>;

beforeEach(async () => {
  await resetDb();
  ed = newEdState();
  mock = installFetchMock(edHandler(ed));
});
afterEach(() => mock.restore());

const creds = () => ({ identifiant: ed.identifiant, password: ed.password });

async function linkEd(client: Client) {
  const res = await client.post('/api/ecoledirecte/link', creds());
  expect(res.status).toBe(200);
  return res;
}

describe('double authentification (QCM)', () => {
  beforeEach(() => {
    ed.requireMfa = true;
  });

  it('renvoie la question au frontend puis valide la réponse', async () => {
    const admin = await bootstrapAdmin('admin');
    const start = await admin.post('/api/ecoledirecte/link', creds());
    expect(start.status).toBe(200);
    expect(start.body.status).toBe('ecoledirecte_mfa');
    expect(start.body.question).toBe('Quelle est la capitale de la France ?');
    expect(start.body.propositions).toEqual(['Lyon', 'Paris']);

    const ok = await admin.post('/api/ecoledirecte/link/mfa', {
      challengeId: start.body.challengeId,
      choice: 1,
      password: ed.password,
    });
    expect(ok.status).toBe(200);
    const status = await admin.get('/api/ecoledirecte/status');
    expect(status.body.linked).toBe(true);
    expect(status.body.displayName).toBe('Camille Dupont');
    expect(status.body.selectedStudentId).toBe(4242);
  });

  it('refuse une mauvaise réponse et invalide le QCM', async () => {
    const admin = await bootstrapAdmin('admin');
    const start = await admin.post('/api/ecoledirecte/link', creds());
    const bad = await admin.post('/api/ecoledirecte/link/mfa', {
      challengeId: start.body.challengeId,
      choice: 0,
      password: ed.password,
    });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('mfa_failed');
    const retry = await admin.post('/api/ecoledirecte/link/mfa', {
      challengeId: start.body.challengeId,
      choice: 1,
      password: ed.password,
    });
    expect(retry.status).toBe(401);
    expect((await admin.get('/api/ecoledirecte/status')).body.linked).toBe(false);
  });

  it('ne stocke ni ne journalise jamais le mot de passe ni la réponse du QCM', async () => {
    const admin = await bootstrapAdmin('admin');
    const start = await admin.post('/api/ecoledirecte/link', creds());
    await admin.post('/api/ecoledirecte/link/mfa', {
      challengeId: start.body.challengeId,
      choice: 1,
      password: ed.password,
    });
    const dump = JSON.stringify([
      (await env.DB.prepare('SELECT * FROM identities').all()).results,
      (await env.DB.prepare('SELECT * FROM login_challenges').all()).results,
      (await env.DB.prepare('SELECT * FROM logs').all()).results,
      (await env.DB.prepare('SELECT * FROM sessions').all()).results,
    ]);
    expect(dump).not.toContain(ed.password);
    expect(dump).not.toContain('Mot2Passe');
    expect(dump).not.toContain('cn-ok');
    // Le mot de passe est bien transmis (encodé) à École Directe.
    expect(ed.received).toContain(ed.password);
  });

  it("ne permet pas de réutiliser le QCM d'un autre utilisateur", async () => {
    const admin = await bootstrapAdmin('admin');
    const start = await admin.post('/api/ecoledirecte/link', creds());
    const intruder = new Client('198.51.100.77');
    const res = await intruder.post('/api/auth/ecoledirecte/mfa', {
      challengeId: start.body.challengeId,
      choice: 1,
      password: ed.password,
    });
    expect(res.status).toBe(401);
  });
});

describe('connexion avec École Directe', () => {
  it('connecte un compte rattaché (identifié par l’id de compte)', async () => {
    const admin = await bootstrapAdmin('admin');
    await linkEd(admin);
    const visitor = new Client('198.51.100.20');
    const res = await visitor.post('/api/auth/ecoledirecte/login', creds());
    expect(res.status).toBe(200);
    expect((await visitor.get('/api/auth/session')).body.authenticated).toBe(true);
  });

  it('gère le QCM à la connexion', async () => {
    const admin = await bootstrapAdmin('admin');
    await linkEd(admin);
    ed.requireMfa = true;
    const visitor = new Client('198.51.100.21');
    const start = await visitor.post('/api/auth/ecoledirecte/login', creds());
    expect(start.body.status).toBe('ecoledirecte_mfa');
    const done = await visitor.post('/api/auth/ecoledirecte/mfa', {
      challengeId: start.body.challengeId,
      choice: 1,
      password: ed.password,
    });
    expect(done.status).toBe(200);
    expect((await visitor.get('/api/auth/session')).body.authenticated).toBe(true);
  });

  it("refuse un compte École Directe non rattaché (pas d'inscription automatique)", async () => {
    await bootstrapAdmin('admin');
    const visitor = new Client('198.51.100.22');
    const res = await visitor.post('/api/auth/ecoledirecte/login', creds());
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('ed_not_linked');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(n?.n).toBe(1);
    const logs = await env.DB.prepare("SELECT * FROM logs WHERE event='login_failed'").all();
    expect(JSON.stringify(logs.results)).toContain('ecoledirecte');
  });

  it('refuse de mauvais identifiants et un compte désactivé', async () => {
    const admin = await bootstrapAdmin('admin');
    await linkEd(admin);
    const bad = await new Client('198.51.100.23').post('/api/auth/ecoledirecte/login', {
      identifiant: ed.identifiant,
      password: 'faux',
    });
    expect(bad.status).toBe(401);
    await env.DB.prepare('UPDATE users SET active = 0').run();
    const inactive = await new Client('198.51.100.24').post(
      '/api/auth/ecoledirecte/login',
      creds(),
    );
    expect(inactive.status).toBe(401);
  });

  it('ne rattache pas un même compte École Directe à deux utilisateurs', async () => {
    const admin = await bootstrapAdmin('admin');
    await linkEd(admin);
    const { createInvitation } = await import('../src/services/invitations');
    const inv = await createInvitation(env, { kind: 'invite', createdBy: null });
    const bob = new Client('198.51.100.25');
    await bob.post('/api/auth/register', {
      token: inv.token,
      username: 'bob',
      password: 'correct-horse-battery',
      displayName: 'Bob',
      acceptPrivacy: true,
    });
    const res = await bob.post('/api/ecoledirecte/link', creds());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ed_already_linked');
  });
});

describe('création de compte avec École Directe', () => {
  async function invite() {
    const { createInvitation } = await import('../src/services/invitations');
    return (await createInvitation(env, { kind: 'invite', createdBy: null })).token;
  }
  const register = (client: Client, token: string) =>
    client.post('/api/auth/ecoledirecte/register', { ...creds(), token, acceptPrivacy: true });

  it('crée le compte, le rattache et connecte, sans identifiant Panel', async () => {
    await bootstrapAdmin('admin');
    const token = await invite();
    const visitor = new Client('198.51.100.30');
    const res = await register(visitor, token);
    expect(res.status).toBe(201);
    const session = (await visitor.get('/api/auth/session')).body;
    expect(session.authenticated).toBe(true);
    expect(session.user.displayName).toBe('Camille Dupont');
    expect(session.user.role).toBe('user');
    expect(session.user.onboarding.status).toBe('pending');
    const account = (await visitor.get('/api/account')).body;
    expect(account.hasPassword).toBe(false);
    expect(account.identities.map((i: { provider: string }) => i.provider)).toEqual([
      'ecoledirecte',
    ]);
    expect((await visitor.get('/api/ecoledirecte/status')).body.linked).toBe(true);
    // Le lien est consommé ; la connexion par École Directe fonctionne ensuite.
    expect((await register(new Client('198.51.100.31'), token)).status).toBe(404);
    const again = new Client('198.51.100.32');
    expect((await again.post('/api/auth/ecoledirecte/login', creds())).status).toBe(200);
  });

  it('gère le QCM et ne consomme le lien qu’une fois le compte créé', async () => {
    await bootstrapAdmin('admin');
    ed.requireMfa = true;
    const token = await invite();
    const visitor = new Client('198.51.100.33');
    const start = await register(visitor, token);
    expect(start.body.status).toBe('ecoledirecte_mfa');
    const bad = await visitor.post('/api/auth/ecoledirecte/register/mfa', {
      challengeId: start.body.challengeId,
      choice: 0,
      password: ed.password,
    });
    expect(bad.status).toBe(401);
    // Un QCM d'inscription ne sert pas à se connecter.
    const retry = await register(visitor, token);
    const wrongRoute = await visitor.post('/api/auth/ecoledirecte/mfa', {
      challengeId: retry.body.challengeId,
      choice: 1,
      password: ed.password,
    });
    expect(wrongRoute.status).toBe(401);
    const again = await register(visitor, token);
    const ok = await visitor.post('/api/auth/ecoledirecte/register/mfa', {
      challengeId: again.body.challengeId,
      choice: 1,
      password: ed.password,
    });
    expect(ok.status).toBe(201);
    expect((await visitor.get('/api/auth/session')).body.authenticated).toBe(true);
  });

  it('refuse un lien invalide avant d’appeler École Directe', async () => {
    await bootstrapAdmin('admin');
    const before = mock.calls.length;
    const res = await register(new Client('198.51.100.34'), 'lien-inexistant-0000');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('invalid_invitation');
    expect(mock.calls.length).toBe(before);
  });

  it('exige l’acceptation de la politique de confidentialité', async () => {
    await bootstrapAdmin('admin');
    const res = await new Client('198.51.100.35').post('/api/auth/ecoledirecte/register', {
      ...creds(),
      token: await invite(),
    });
    expect(res.status).toBe(400);
  });

  it('refuse un compte École Directe déjà rattaché sans consommer le lien', async () => {
    const admin = await bootstrapAdmin('admin');
    await linkEd(admin);
    const token = await invite();
    const res = await register(new Client('198.51.100.36'), token);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ed_already_linked');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(n?.n).toBe(1);
    const used = await env.DB.prepare('SELECT used_at_ts FROM invitations').first<{
      used_at_ts: number | null;
    }>();
    expect(used?.used_at_ts).toBeNull();
  });
});

describe('synchronisation des devoirs et notes', () => {
  it('ne copie plus les devoirs en tâches et stocke les notes', async () => {
    const admin = await bootstrapAdmin('admin');
    await linkEd(admin);
    const first = await admin.post('/api/ecoledirecte/sync');
    expect(first.status).toBe(200);
    expect(first.body.homework).toBe(2);
    await admin.post('/api/ecoledirecte/sync');

    const tasks = await env.DB.prepare("SELECT * FROM tasks WHERE source = 'ecoledirecte'").all();
    expect(tasks.results).toHaveLength(0);

    const grades = await admin.get('/api/ecoledirecte/grades');
    expect(grades.body.grades).toHaveLength(2); // la note vide est ignorée
    expect(grades.body.grades[0]).toMatchObject({ subject: 'ANGLAIS', value: '17' });

    // Le contenu des notes n'est jamais stocké en clair.
    const rows = await env.DB.prepare('SELECT * FROM ed_grades').all();
    const dump = JSON.stringify(rows.results);
    expect(dump).not.toContain('ANGLAIS');
    expect(dump).not.toContain('"17"');

    const status = await admin.get('/api/ecoledirecte/status');
    expect(status.body.lastStatus).toBe('ok');
  });

  it('crée à la demande une tâche dérivée par devoir, sans doublon, suivie par « effectué »', async () => {
    const admin = await bootstrapAdmin('admin');
    await linkEd(admin);
    const body = { date: '2099-12-01', subject: 'MATHEMATIQUES' };
    const first = await admin.post('/api/ecoledirecte/homework/42/task', body);
    expect(first.status).toBe(200);
    expect(first.body.task).toMatchObject({
      source: 'ecoledirecte',
      title: 'MATHEMATIQUES — devoir pour le 01/12',
      dueAt: '2099-12-01T22:59:00.000Z', // 23:59 à Paris (UTC+1)
      status: 'todo',
    });
    expect(first.body.task.sourceRef).toMatch(/:42$/);

    // Priorité choisie par l'utilisateur conservée, même tâche renvoyée au second appel.
    await admin.patch(`/api/tasks/${first.body.task.id}`, { priority: 'urgent' });
    const again = await admin.post('/api/ecoledirecte/homework/42/task', body);
    expect(again.body.task.id).toBe(first.body.task.id);
    expect(again.body.task.priority).toBe('urgent');
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM tasks WHERE source='ecoledirecte'",
    ).first<any>();
    expect(count.n).toBe(1);

    expect(
      (await admin.put('/api/ecoledirecte/homework/done', { done: [42], notDone: [] })).status,
    ).toBe(200);
    expect((await admin.get(`/api/tasks/${first.body.task.id}`)).body.task.status).toBe('done');

    expect((await admin.post('/api/ecoledirecte/homework/0/task', body)).status).toBe(400);
    expect(
      (await admin.post('/api/ecoledirecte/homework/42/task', { date: 'demain' })).status,
    ).toBe(400);
  });

  it('refuse une tâche dérivée sans École Directe rattaché', async () => {
    const admin = await bootstrapAdmin('admin');
    const res = await admin.post('/api/ecoledirecte/homework/42/task', {
      date: '2099-12-01',
      subject: 'MATHEMATIQUES',
    });
    expect(res.status).toBe(404);
  });

  it("détecte l'expiration du jeton, le signale et journalise l'erreur", async () => {
    const admin = await bootstrapAdmin('admin');
    await linkEd(admin);
    ed.tokenValid = false;
    const res = await admin.post('/api/ecoledirecte/sync');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('reauth_required');
    const status = await admin.get('/api/ecoledirecte/status');
    expect(status.body.needsReauth).toBe(true);
    expect(status.body.lastError).toBe('token_expired');
    const logs = await env.DB.prepare("SELECT * FROM logs WHERE event = 'ed_token_expired'").all();
    expect(logs.results).toHaveLength(1);

    // Reconnexion : le statut est rétabli.
    ed.tokenValid = true;
    await linkEd(admin);
    expect((await admin.get('/api/ecoledirecte/status')).body.needsReauth).toBe(false);
    expect((await admin.post('/api/ecoledirecte/sync')).status).toBe(200);
  });

  it('gère un compte parent avec plusieurs élèves (choix de l’élève)', async () => {
    ed.typeCompte = '1';
    ed.students = [
      { id: 501, prenom: 'Léa', nom: 'Dupont' },
      { id: 502, prenom: 'Hugo', nom: 'Dupont' },
    ];
    const admin = await bootstrapAdmin('admin');
    await linkEd(admin);
    const status = await admin.get('/api/ecoledirecte/status');
    expect(status.body.students).toHaveLength(2);
    expect(status.body.selectedStudentId).toBeNull();

    const early = await admin.post('/api/ecoledirecte/sync');
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('student_required');

    expect((await admin.put('/api/ecoledirecte/student', { studentId: 999 })).status).toBe(404);
    expect((await admin.put('/api/ecoledirecte/student', { studentId: 502 })).status).toBe(200);
    expect((await admin.post('/api/ecoledirecte/sync')).status).toBe(200);
    const derived = await admin.post('/api/ecoledirecte/homework/7/task', {
      date: '2099-12-01',
      subject: 'ANGLAIS',
    });
    expect(derived.body.task.sourceRef).toBe('502:7');
    const appelsNotes = mock.calls.filter((c) =>
      /\/eleves\/502\/notes\.awp$/i.test(c.url.pathname),
    );
    expect(appelsNotes).toHaveLength(1);
  });
});
