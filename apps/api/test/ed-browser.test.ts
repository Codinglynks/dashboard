import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runScheduled } from '../src/cron';
import { CRON_ED } from '../src/services/cron-sync';
import { bootstrapAdmin, Client, registerUser, resetDb, userIdOf } from './helpers';
import { edHandler, installFetchMock, newEdState } from './mocks';

let mock: ReturnType<typeof installFetchMock> | undefined;
afterEach(() => mock?.restore());
beforeEach(async () => {
  await resetDb();
  mock = undefined;
});

const account = (over: Record<string, unknown> = {}) => ({
  id: 4242,
  accountType: 'E',
  displayName: 'Camille Dupont',
  students: [{ id: 4242, name: 'Camille Dupont' }],
  ...over,
});

const hw = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  subject: 'MATHEMATIQUES',
  dueDate: '2099-12-01',
  done: false,
  content: 'Exercices 1 à 5',
  ...over,
});
const grade = (id: string) => ({
  id,
  subject: 'FRANCAIS',
  title: 'Dictée',
  date: '2026-11-20',
  value: '17',
  outOf: '20',
  coef: '1',
  classAverage: '12',
});

describe('mode navigateur : rattachement', () => {
  it('rattache sans mot de passe, sélectionne l’élève unique et rend le contexte', async () => {
    const c = await bootstrapAdmin('admin');
    const res = await c.post('/api/ecoledirecte/link-browser', {
      account: account(),
      fa: { cn: 'cn-secret-device', cv: 'cv-secret-device' },
    });
    expect(res.status).toBe(200);
    expect(res.body.selectedStudentId).toBe(4242);

    const status = await c.get('/api/ecoledirecte/status');
    expect(status.body).toMatchObject({
      linked: true,
      mode: 'browser',
      displayName: 'Camille Dupont',
      needsReauth: false,
    });
    const ctx = await c.get('/api/ecoledirecte/browser-context');
    expect(ctx.body).toMatchObject({
      linked: true,
      mode: 'browser',
      fa: { cn: 'cn-secret-device', cv: 'cv-secret-device' },
    });

    const rows = JSON.stringify((await env.DB.prepare('SELECT * FROM identities').all()).results);
    expect(rows).not.toContain('cn-secret-device'); // chiffré
    const sub = await env.DB.prepare(
      "SELECT provider_subject FROM identities WHERE provider = 'ecoledirecte'",
    ).first<any>();
    expect(sub.provider_subject).toBe(`browser:${await userIdOf('admin')}`);
  });

  it('exige de choisir l’élève pour un compte parent, et refuse un autre compte', async () => {
    const c = await bootstrapAdmin('admin');
    const parent = account({
      accountType: '1',
      students: [
        { id: 501, name: 'Léa' },
        { id: 502, name: 'Hugo' },
      ],
    });
    await c.post('/api/ecoledirecte/link-browser', { account: parent });
    expect((await c.get('/api/ecoledirecte/status')).body.selectedStudentId).toBeNull();
    expect((await c.put('/api/ecoledirecte/student', { studentId: 502 })).status).toBe(200);
    // Re-rattachement du même compte : l'élève choisi est conservé.
    await c.post('/api/ecoledirecte/link-browser', { account: parent });
    expect((await c.get('/api/ecoledirecte/status')).body.selectedStudentId).toBe(502);
    // Autre compte ED : refusé.
    const other = await c.post('/api/ecoledirecte/link-browser', { account: account({ id: 999 }) });
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe('ed_account_mismatch');
  });

  it('valide strictement les données reçues', async () => {
    const c = await bootstrapAdmin('admin');
    expect(
      (await c.post('/api/ecoledirecte/link-browser', { account: account({ id: -1 }) })).status,
    ).toBe(400);
    expect(
      (
        await c.post('/api/ecoledirecte/link-browser', {
          account: account({ displayName: 'x'.repeat(500) }),
        })
      ).status,
    ).toBe(400);
    expect((await c.post('/api/ecoledirecte/link-browser', {})).status).toBe(400);
  });
});

describe('mode navigateur : import', () => {
  async function linked() {
    const c = await bootstrapAdmin('admin');
    await c.post('/api/ecoledirecte/link-browser', { account: account() });
    return c;
  }

  it('importe devoirs et notes sans doublon (mêmes règles que la synchro serveur)', async () => {
    const c = await linked();
    const body = {
      studentId: 4242,
      homework: [hw('111'), hw('222', { subject: 'FRANCAIS', dueDate: '2099-12-02' })],
      grades: [grade('g1')],
    };
    const first = await c.post('/api/ecoledirecte/import', body);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ homework: 2, grades: 1 });

    await env.DB.prepare(
      "UPDATE tasks SET priority = 'urgent' WHERE source_ref = '4242:111'",
    ).run();
    await c.post('/api/ecoledirecte/import', {
      ...body,
      homework: [
        hw('111', { done: true }),
        hw('222', { subject: 'FRANCAIS', dueDate: '2099-12-02' }),
      ],
    });
    const tasks = await env.DB.prepare(
      "SELECT * FROM tasks WHERE source = 'ecoledirecte' ORDER BY due_at",
    ).all<any>();
    expect(tasks.results).toHaveLength(2);
    expect(tasks.results[0].status).toBe('done');
    expect(tasks.results[0].priority).toBe('urgent');
    expect(tasks.results[0].title).toContain('MATHEMATIQUES');
    expect(tasks.results[0].due_at).toBe('2099-12-01T22:59:00.000Z');
    expect((await c.get('/api/ecoledirecte/grades')).body.grades).toHaveLength(1);
    expect((await c.get('/api/ecoledirecte/status')).body).toMatchObject({ lastStatus: 'ok' });
  });

  it('refuse un autre élève, des données invalides et les comptes non rattachés', async () => {
    const c = await linked();
    expect(
      (await c.post('/api/ecoledirecte/import', { studentId: 1, homework: [], grades: [] })).status,
    ).toBe(409);
    expect(
      (
        await c.post('/api/ecoledirecte/import', {
          studentId: 4242,
          homework: [hw('1', { dueDate: 'demain' })],
          grades: [],
        })
      ).status,
    ).toBe(400);
    const many = Array.from({ length: 151 }, (_, i) => hw(`h${i}`));
    expect(
      (await c.post('/api/ecoledirecte/import', { studentId: 4242, homework: many, grades: [] }))
        .status,
    ).toBe(400);
    const bob = await registerUser('bob', '198.51.100.150');
    expect(
      (
        await bob.post('/api/ecoledirecte/import', {
          studentId: 4242,
          homework: [hw('1')],
          grades: [],
        })
      ).status,
    ).toBe(404);
  });

  it('isole les données importées entre utilisateurs', async () => {
    const alice = await linked();
    const bob = await registerUser('bob', '198.51.100.151');
    await bob.post('/api/ecoledirecte/link-browser', {
      account: account({ id: 7777, students: [{ id: 7777, name: 'Bob' }] }),
    });
    await alice.post('/api/ecoledirecte/import', {
      studentId: 4242,
      homework: [hw('111')],
      grades: [grade('g1')],
    });
    await bob.post('/api/ecoledirecte/import', {
      studentId: 7777,
      homework: [hw('333', { subject: 'ANGLAIS' })],
      grades: [],
    });
    const aliceTasks = (await alice.get('/api/tasks')).body.tasks.map((t: any) => t.title);
    const bobTasks = (await bob.get('/api/tasks')).body.tasks.map((t: any) => t.title);
    expect(aliceTasks.join()).toContain('MATHEMATIQUES');
    expect(aliceTasks.join()).not.toContain('ANGLAIS');
    expect(bobTasks.join()).toContain('ANGLAIS');
    expect(bobTasks.join()).not.toContain('MATHEMATIQUES');
    expect((await bob.get('/api/ecoledirecte/grades')).body.grades).toEqual([]);
  });
});

describe('mode navigateur : garde-fous', () => {
  it('une identité navigateur ne permet JAMAIS de se connecter (non vérifiée par le serveur)', async () => {
    const ed = newEdState();
    mock = installFetchMock(edHandler(ed));
    const c = await bootstrapAdmin('admin');
    await c.post('/api/ecoledirecte/link-browser', { account: account({ id: ed.accountId }) });
    const visitor = new Client('198.51.100.160');
    const res = await visitor.post('/api/auth/ecoledirecte/login', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('ed_not_linked');
    expect((await visitor.get('/api/account')).status).toBe(401);
  });

  it('la synchro serveur et le cron laissent ces comptes au navigateur', async () => {
    mock = installFetchMock(() => undefined); // tout appel réseau ferait échouer le test
    const c = await bootstrapAdmin('admin');
    await c.post('/api/ecoledirecte/link-browser', { account: account() });
    const sync = await c.post('/api/ecoledirecte/sync');
    expect(sync.status).toBe(409);
    expect(sync.body.error.code).toBe('browser_sync_required');
    await runScheduled({ cron: CRON_ED } as unknown as ScheduledController, env);
    expect(mock.calls).toHaveLength(0);
  });

  it('ne dépend pas du mode serveur existant (et inversement)', async () => {
    const ed = newEdState();
    mock = installFetchMock(edHandler(ed));
    const c = await bootstrapAdmin('admin');
    await c.post('/api/ecoledirecte/link', { identifiant: ed.identifiant, password: ed.password });
    const res = await c.post('/api/ecoledirecte/link-browser', { account: account() });
    expect(res.status).toBe(409);
    expect(
      (await c.post('/api/ecoledirecte/import', { studentId: 4242, homework: [], grades: [] })).body
        .error.code,
    ).toBe('not_browser_mode');
    expect((await c.get('/api/ecoledirecte/browser-context')).body.fa).toBeNull();
  });

  it('expose la configuration publique (connexion ED via relais uniquement)', async () => {
    const c = new Client();
    expect((await c.get('/api/auth/config')).body.edServerEnabled).toBe(false);
  });
});
