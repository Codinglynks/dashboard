import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin, Client, registerUser, resetDb } from './helpers';

beforeEach(() => resetDb());

const session = async (c: Client) => (await c.get('/api/auth/session')).body.user;

describe('état de l’assistant : création des comptes', () => {
  it('le premier administrateur et un invité démarrent en cours, sur la page d’accueil par défaut', async () => {
    const admin = await bootstrapAdmin('admin', '203.0.113.71');
    const bob = await registerUser('bob', '198.51.100.171');
    for (const c of [admin, bob]) {
      const user = await session(c);
      expect(user.onboarding).toMatchObject({
        status: 'pending',
        step: null,
        skipped: [],
        completedAt: null,
      });
      expect(user.onboarding.startedAt).toEqual(expect.any(String));
      expect(user.homePage).toBe('dashboard');
    }
  });

  it('GET /api/onboarding renvoie le même état que la session, et demande une connexion', async () => {
    const bob = await registerUser('bob', '198.51.100.172');
    expect((await bob.get('/api/onboarding')).body).toEqual((await session(bob)).onboarding);
    expect((await new Client('198.51.100.173').get('/api/onboarding')).status).toBe(401);
  });
});

describe('PATCH /api/onboarding', () => {
  it('passe, avance, recule et reprend après une nouvelle session', async () => {
    const bob = await registerUser('bob', '198.51.100.174');
    let res = await bob.patch('/api/onboarding', { type: 'advance', from: 'welcome', to: 'ed' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'pending', step: 'ed', skipped: [] });

    res = await bob.patch('/api/onboarding', { type: 'skip', from: 'ed', to: 'google' });
    expect(res.body).toMatchObject({ step: 'google', skipped: ['ed'] });

    res = await bob.patch('/api/onboarding', { type: 'goto', step: 'ed' });
    expect(res.body).toMatchObject({ step: 'ed', skipped: ['ed'] });

    // « Suivant » sur une étape précédemment passée la retire des étapes passées
    res = await bob.patch('/api/onboarding', { type: 'advance', from: 'ed', to: 'google' });
    expect(res.body).toMatchObject({ step: 'google', skipped: [] });

    // Reprise : un nouveau client qui se reconnecte retrouve l'état (stocké en base, pas dans l'onglet)
    const again = new Client('198.51.100.175');
    const login = await again.post('/api/auth/login', {
      username: 'bob',
      password: 'correct-horse-battery',
    });
    expect(login.status).toBe(200);
    expect((await session(again)).onboarding).toMatchObject({ step: 'google', skipped: [] });
  });

  it('terminer fige l’assistant : une action tardive est ignorée, la relance repart de zéro', async () => {
    const bob = await registerUser('bob', '198.51.100.176');
    await bob.patch('/api/onboarding', { type: 'skip', from: 'welcome', to: 'ed' });
    const done = await bob.patch('/api/onboarding', { type: 'complete' });
    expect(done.body).toMatchObject({ status: 'completed', step: 'done' });
    expect(done.body.completedAt).toEqual(expect.any(String));

    const late = await bob.patch('/api/onboarding', { type: 'goto', step: 'ed' });
    expect(late.status).toBe(200);
    expect(late.body).toMatchObject({ status: 'completed', step: 'done' });

    const restarted = await bob.patch('/api/onboarding', { type: 'restart' });
    expect(restarted.body).toMatchObject({
      status: 'pending',
      step: null,
      skipped: [],
      completedAt: null,
    });
  });

  it('quitter marque l’assistant comme quitté', async () => {
    const bob = await registerUser('bob', '198.51.100.177');
    const res = await bob.patch('/api/onboarding', { type: 'dismiss' });
    expect(res.body).toMatchObject({ status: 'dismissed' });
    expect((await session(bob)).onboarding.status).toBe('dismissed');
  });

  it('refuse les corps invalides sans rien modifier', async () => {
    const bob = await registerUser('bob', '198.51.100.178');
    for (const body of [
      { type: 'goto', step: 'nope' },
      { type: 'skip', from: 'ed' },
      { type: 'complete', status: 'idle' },
      { type: 'hack' },
      {},
    ]) {
      const res = await bob.patch('/api/onboarding', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe('validation_error');
    }
    expect((await session(bob)).onboarding).toMatchObject({ status: 'pending', step: null });
  });

  it('exige une session et le jeton CSRF', async () => {
    const bob = await registerUser('bob', '198.51.100.179');
    const anon = new Client('198.51.100.180');
    expect((await anon.patch('/api/onboarding', { type: 'complete' })).status).toBe(401);
    const noCsrf = await bob.req('PATCH', '/api/onboarding', { type: 'complete' }, { csrf: false });
    expect(noCsrf.status).toBe(403);
    expect((await session(bob)).onboarding.status).toBe('pending');
  });

  it('ne touche que le compte connecté', async () => {
    const admin = await bootstrapAdmin('admin', '203.0.113.72');
    const bob = await registerUser('bob', '198.51.100.181');
    await bob.patch('/api/onboarding', { type: 'complete' });
    expect((await session(admin)).onboarding.status).toBe('pending');
    expect((await session(bob)).onboarding.status).toBe('completed');
  });

  it('une valeur inattendue en base ne casse pas la session', async () => {
    const bob = await registerUser('bob', '198.51.100.182');
    await env.DB.prepare(
      "UPDATE users SET onboarding_step = 'obsolete', onboarding_skipped = 'pas du json', home_page = 'inconnue' WHERE display_name = 'bob'",
    ).run();
    const user = await session(bob);
    expect(user.onboarding).toMatchObject({ step: null, skipped: [] });
    expect(user.homePage).toBe('dashboard');
  });
});

describe('PATCH /api/account/preferences', () => {
  it('enregistre la page d’accueil, relue avec la session', async () => {
    const bob = await registerUser('bob', '198.51.100.183');
    const res = await bob.patch('/api/account/preferences', { homePage: 'agenda' });
    expect(res.status).toBe(200);
    expect((await session(bob)).homePage).toBe('agenda');
  });

  it('enregistre la note maximale des objectifs sans toucher à la page d’accueil', async () => {
    const bob = await registerUser('bob', '198.51.100.185');
    expect((await session(bob)).goalMaxGrade).toBe(18);
    await bob.patch('/api/account/preferences', { homePage: 'agenda' });
    const res = await bob.patch('/api/account/preferences', { goalMaxGrade: 16.5 });
    expect(res.status).toBe(200);
    expect(await session(bob)).toMatchObject({ goalMaxGrade: 16.5, homePage: 'agenda' });
    for (const bad of [{ goalMaxGrade: 21 }, { goalMaxGrade: 0 }, {}]) {
      expect((await bob.patch('/api/account/preferences', bad)).status).toBe(400);
    }
  });

  it('refuse une page inconnue ou des champs en trop', async () => {
    const bob = await registerUser('bob', '198.51.100.184');
    expect((await bob.patch('/api/account/preferences', { homePage: 'admin' })).status).toBe(400);
    expect(
      (await bob.patch('/api/account/preferences', { homePage: 'agenda', role: 'admin' })).status,
    ).toBe(400);
    expect((await session(bob)).homePage).toBe('dashboard');
  });
});

describe('POST /api/admin/users/:id/onboarding/reset', () => {
  async function setup() {
    const admin = await bootstrapAdmin('admin', '203.0.113.73');
    const bob = await registerUser('bob', '198.51.100.185');
    const bobId = (await admin.get('/api/admin/users')).body.users.find(
      (u: any) => u.displayName === 'bob',
    ).id as string;
    return { admin, bob, bobId };
  }

  it('relance l’assistant, garde la page d’accueil et laisse une trace dans l’audit', async () => {
    const { admin, bob, bobId } = await setup();
    await bob.patch('/api/account/preferences', { homePage: 'homeworks' });
    await bob.patch('/api/onboarding', { type: 'skip', from: 'welcome', to: 'ed' });
    await bob.patch('/api/onboarding', { type: 'complete' });

    const res = await admin.post(`/api/admin/users/${bobId}/onboarding/reset`);
    expect(res.status).toBe(200);

    // Sa session n'est pas fermée : elle relit l'état à la requête suivante.
    const user = await session(bob);
    expect(user.onboarding).toMatchObject({
      status: 'pending',
      step: null,
      skipped: [],
      completedAt: null,
    });
    expect(user.homePage).toBe('homeworks');

    const audit = await admin.get('/api/admin/audit');
    expect(audit.body.entries[0]).toMatchObject({
      action: 'onboarding_reset',
      actorName: 'Admin',
      targetUserName: 'bob',
    });
  });

  it('la liste des comptes indique l’état de l’assistant', async () => {
    const { admin, bob } = await setup();
    await bob.patch('/api/onboarding', { type: 'dismiss' });
    const users = (await admin.get('/api/admin/users')).body.users;
    expect(users.find((u: any) => u.displayName === 'bob').onboardingStatus).toBe('dismissed');
    expect(users.find((u: any) => u.displayName === 'Admin').onboardingStatus).toBe('pending');
  });

  it('réservé aux administrateurs, avec CSRF', async () => {
    const { admin, bob, bobId } = await setup();
    const adminId = (await admin.get('/api/account')).body.user.id as string;
    expect((await bob.post(`/api/admin/users/${adminId}/onboarding/reset`)).status).toBe(403);
    expect(
      (await new Client('198.51.100.186').post(`/api/admin/users/${bobId}/onboarding/reset`))
        .status,
    ).toBe(401);
    const noCsrf = await admin.req(
      'POST',
      `/api/admin/users/${bobId}/onboarding/reset`,
      {},
      { csrf: false },
    );
    expect(noCsrf.status).toBe(403);
  });

  it('compte inconnu : 404, compte désactivé : 409', async () => {
    const { admin, bobId } = await setup();
    expect((await admin.post('/api/admin/users/inconnu/onboarding/reset')).status).toBe(404);
    await admin.post(`/api/admin/users/${bobId}/deactivate`);
    const res = await admin.post(`/api/admin/users/${bobId}/onboarding/reset`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('user_inactive');
  });
});
