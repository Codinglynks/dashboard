import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { currentStep, totpAt } from '../src/lib/totp';
import { createInvitation } from '../src/services/invitations';
import {
  ADMIN_TOTP_SECRET,
  bootstrapAdmin,
  bootstrapRawAdmin,
  Client,
  connectGoogle,
  PASSWORD,
  registerUser,
  resetDb,
  secureAdmin,
  userIdOf,
  signIn,
} from './helpers';
import {
  compose,
  edHandler,
  googleOAuthHandler,
  installFetchMock,
  newEdState,
  newGoogleState,
} from './mocks';

let mock: ReturnType<typeof installFetchMock> | undefined;
beforeEach(async () => {
  await resetDb();
  mock = undefined;
});
afterEach(() => mock?.restore());

const code = (offset = 0) => totpAt(ADMIN_TOTP_SECRET, currentStep() + offset);
/** Code faux à coup sûr : différent de tous ceux acceptés en ce moment. */
async function wrongCode(): Promise<string> {
  const valid = await Promise.all([-2, -1, 0, 1, 2].map((o) => code(o)));
  return ['000000', '111111', '222222', '333333', '444444', '555555'].find(
    (c) => !valid.includes(c),
  )!;
}

/** Admin avec double authentification, panel verrouillé. */
async function lockedAdmin(opts: { skipLogin?: boolean } = {}): Promise<Client> {
  const c = await bootstrapRawAdmin('admin');
  await secureAdmin('admin', { skipLogin: false, unlock: false, ...opts });
  return c;
}

const sessionUser = async (c: Client) => (await c.get('/api/auth/session')).body.user;
const login = (c: Client) => c.post('/api/auth/login', { username: 'admin', password: PASSWORD });

describe('double authentification obligatoire des admins', () => {
  it('bloque un admin sans TOTP jusqu’à son ajout, puis laisse le panel Admin verrouillé', async () => {
    const admin = await bootstrapRawAdmin('admin');
    expect((await sessionUser(admin)).totpSetupRequired).toBe(true);
    for (const path of ['/api/tasks', '/api/dashboard', '/api/admin/users', '/api/onboarding']) {
      const res = await admin.get(path);
      expect(res.status, path).toBe(403);
      expect(res.body.error.code, path).toBe('totp_setup_required');
    }
    expect((await admin.post('/api/admin/invitations', {})).body.error.code).toBe(
      'totp_setup_required',
    );

    expect((await admin.get('/api/account')).body.totpEnabled).toBe(false);
    const setup = await admin.post('/api/account/totp/setup');
    const step = currentStep();
    const enable = await admin.post('/api/account/totp/enable', {
      code: await totpAt(setup.body.secret, step),
    });
    expect(enable.status).toBe(200);

    expect(await sessionUser(admin)).toMatchObject({
      totpSetupRequired: false,
      adminUnlockSeconds: 0,
    });
    expect((await admin.get('/api/tasks')).status).toBe(200);
    expect((await admin.get('/api/admin/users')).body.error.code).toBe('admin_locked');
  });

  it('s’applique aussitôt à un utilisateur promu, jamais à un utilisateur simple', async () => {
    const admin = await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.10');
    expect((await sessionUser(bob)).totpSetupRequired).toBe(false);
    expect((await bob.get('/api/tasks')).status).toBe(200);
    await admin.patch(`/api/admin/users/${await userIdOf('bob')}/role`, { role: 'admin' });
    await signIn(bob, 'bob');
    expect((await bob.get('/api/tasks')).body.error.code).toBe('totp_setup_required');
  });

  it('laisse un admin sans mot de passe en créer un, puis ajouter le TOTP', async () => {
    const admin = await bootstrapRawAdmin('admin');
    await env.DB.prepare("DELETE FROM identities WHERE provider = 'password'").run();
    expect((await admin.post('/api/account/totp/setup')).body.error.code).toBe('password_required');
    const created = await admin.post('/api/account/password', {
      username: 'admin',
      newPassword: PASSWORD,
    });
    expect(created.status).toBe(200);
    expect((await admin.post('/api/account/totp/setup')).status).toBe(200);
  });

  it('refuse à un admin de détacher son mot de passe (le TOTP en dépend)', async () => {
    mock = installFetchMock(googleOAuthHandler(newGoogleState()));
    const admin = await bootstrapAdmin('admin');
    await connectGoogle(admin, null);
    const { identities } = (await admin.get('/api/account')).body;
    expect(identities).toHaveLength(2);
    const password = identities.find((i: any) => i.provider === 'password');
    const res = await admin.del(`/api/account/identities/${password.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('admin_password_required');
  });

  it('changer d’application (désactivation) reverrouille et impose un nouvel ajout', async () => {
    const admin = await bootstrapAdmin('admin');
    const res = await admin.post('/api/account/totp/disable', {
      password: PASSWORD,
      code: await code(),
    });
    expect(res.status).toBe(200);
    expect(await sessionUser(admin)).toMatchObject({
      totpSetupRequired: true,
      adminUnlockSeconds: 0,
    });
  });
});

describe('verrou du panel Admin', () => {
  it('verrouille toutes les routes admin, sauf le déverrouillage et les invitations', async () => {
    const admin = await lockedAdmin();
    const csrf = await admin.refreshCsrf();
    const open: string[] = [];
    for (const r of app.routes) {
      if (r.method === 'ALL' || !r.path.startsWith('/api/admin')) continue;
      const path = r.path.replace(/:[A-Za-z]+/g, 'x');
      const res = await admin.req(r.method, path, r.method === 'GET' ? undefined : {}, { csrf });
      if (res.body?.error?.code !== 'admin_locked') open.push(`${r.method} ${r.path}`);
    }
    expect(open.sort()).toEqual([
      'DELETE /api/admin/invitations/:id',
      'GET /api/admin/invitations',
      'POST /api/admin/invitations',
      'POST /api/admin/lock',
      'POST /api/admin/unlock',
      'POST /api/admin/unlock/device',
      'POST /api/admin/unlock/device/options',
    ]);
  });

  it('laisse inviter un utilisateur sans code, mais pas un administrateur', async () => {
    const admin = await lockedAdmin();
    expect((await admin.post('/api/admin/invitations', { role: 'user' })).status).toBe(201);
    const refused = await admin.post('/api/admin/invitations', { role: 'admin' });
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('admin_locked');
    const { invitations } = (await admin.get('/api/admin/invitations')).body;
    expect(invitations).toHaveLength(1);
    expect((await admin.del(`/api/admin/invitations/${invitations[0].id}`)).status).toBe(200);

    await admin.post('/api/admin/unlock', { code: await code() });
    expect((await admin.post('/api/admin/invitations', { role: 'admin' })).status).toBe(201);
  });

  it('se déverrouille 15 minutes, pour cette session seulement', async () => {
    const admin = await lockedAdmin({ skipLogin: true });
    const other = new Client('198.51.100.20');
    expect((await login(other)).body.status).toBe('ok');

    const res = await admin.post('/api/admin/unlock', { code: await code() });
    expect(res.status).toBe(200);
    expect(res.body.adminUnlockSeconds).toBe(900);
    const left = (await sessionUser(admin)).adminUnlockSeconds;
    expect(left).toBeGreaterThan(880);
    expect(left).toBeLessThanOrEqual(900);
    expect((await admin.get('/api/admin/users')).status).toBe(200);
    expect((await other.get('/api/admin/users')).body.error.code).toBe('admin_locked');
    const audit = (await admin.get('/api/admin/audit')).body.entries;
    expect(audit.some((e: any) => e.action === 'admin_unlocked')).toBe(true);

    await env.DB.prepare(
      'UPDATE sessions SET admin_unlocked_until_ts = admin_unlocked_until_ts - 900',
    ).run();
    expect((await admin.get('/api/admin/users')).body.error.code).toBe('admin_locked');
    expect((await sessionUser(admin)).adminUnlockSeconds).toBe(0);
  });

  it('refuse un code faux ou déjà utilisé, et journalise l’échec', async () => {
    const admin = await lockedAdmin();
    const bad = await admin.post('/api/admin/unlock', { code: await wrongCode() });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('invalid_totp');

    const visitor = new Client('198.51.100.21');
    const used = await code();
    const start = await login(visitor);
    const done = await visitor.post('/api/auth/login/totp', {
      challengeId: start.body.challengeId,
      code: used,
    });
    expect(done.status).toBe(200);
    const reused = await visitor.post('/api/admin/unlock', { code: used });
    expect(reused.body.error.code).toBe('totp_reused');
    expect((await visitor.get('/api/admin/users')).body.error.code).toBe('admin_locked');

    const logs = await env.DB.prepare(
      "SELECT detail FROM logs WHERE event = 'admin_unlock_failed' ORDER BY id",
    ).all<{ detail: string }>();
    expect(logs.results.map((l) => JSON.parse(l.detail).reason)).toEqual([
      'invalid_totp',
      'totp_reused',
    ]);
  });

  it('un même code envoyé deux fois en même temps n’ouvre qu’une session', async () => {
    const admin = await lockedAdmin({ skipLogin: true });
    const other = new Client('198.51.100.23');
    await login(other);
    await Promise.all([admin.refreshCsrf(), other.refreshCsrf()]);
    const body = { code: await code() };
    const res = await Promise.all([admin, other].map((c) => c.post('/api/admin/unlock', body)));
    expect(res.map((r) => r.status).sort()).toEqual([200, 400]);
    const refused = res.find((r) => r.status === 400)!;
    expect(refused.body.error.code).toBe('totp_reused');
  });

  it('limite les tentatives, même avec le bon code ensuite', async () => {
    const admin = await lockedAdmin();
    const wrong = await wrongCode();
    // Fenêtre fixe de 10 min : deux séries couvrent un éventuel changement de fenêtre pendant le test.
    let last = 400;
    for (let i = 0; i < 21 && last !== 429; i++) {
      last = (await admin.post('/api/admin/unlock', { code: wrong })).status;
    }
    expect(last).toBe(429);
    expect((await admin.post('/api/admin/unlock', { code: await code() })).status).toBe(429);
  });

  it('un utilisateur simple ne peut pas déverrouiller', async () => {
    await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.22');
    const res = await bob.post('/api/admin/unlock', { code: '123456' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });
});

describe('code à la connexion des admins', () => {
  const edLogin = (c: Client, ed: ReturnType<typeof newEdState>) =>
    c.post('/api/auth/ecoledirecte/login', { identifiant: ed.identifiant, password: ed.password });

  async function googleLogin(c: Client): Promise<string> {
    const start = await c.raw('GET', '/api/auth/google/login');
    const state = new URL(start.headers.get('Location')!).searchParams.get('state')!;
    const res = await c.raw('GET', `/api/auth/google/callback?code=auth-code&state=${state}`);
    return res.headers.get('Location')!;
  }

  it('est demandé avec École Directe et Google, et garde la méthode d’origine', async () => {
    const ed = newEdState();
    mock = installFetchMock(compose(googleOAuthHandler(newGoogleState()), edHandler(ed)));
    const admin = await lockedAdmin();
    await connectGoogle(admin, null);
    const link = await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    expect(link.status).toBe(200);

    const viaEd = new Client('198.51.100.30');
    const start = await edLogin(viaEd, ed);
    expect(start.body.status).toBe('totp_required');
    expect((await sessionUser(viaEd)) ?? null).toBeNull();
    const ok = await viaEd.post('/api/auth/login/totp', {
      challengeId: start.body.challengeId,
      code: await code(),
    });
    expect(ok.status).toBe(200);
    expect((await sessionUser(viaEd)).role).toBe('admin');

    const viaGoogle = new Client('198.51.100.31');
    const location = await googleLogin(viaGoogle);
    expect(location).toMatch(/^\/login#totp=.{20,}$/);
    expect((await sessionUser(viaGoogle)) ?? null).toBeNull();
    const okGoogle = await viaGoogle.post('/api/auth/login/totp', {
      challengeId: location.split('#totp=')[1],
      code: await code(1),
    });
    expect(okGoogle.status).toBe(200);

    const methods = await env.DB.prepare('SELECT method FROM sessions ORDER BY rowid').all<{
      method: string;
    }>();
    expect(methods.results.map((m) => m.method)).toEqual(['password', 'ecoledirecte', 'google']);
  });

  it('se désactive avec un code, pour toutes les méthodes, sans ouvrir le panel Admin', async () => {
    const ed = newEdState();
    mock = installFetchMock(compose(googleOAuthHandler(newGoogleState()), edHandler(ed)));
    const admin = await lockedAdmin();
    await connectGoogle(admin, null);
    await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    const patch = (body: unknown) => admin.patch('/api/account/totp/login', body);
    expect((await patch({ required: false })).body.error.code).toBe('totp_code_required');
    expect((await patch({ required: false, code: await wrongCode() })).body.error.code).toBe(
      'invalid_totp',
    );
    expect((await admin.get('/api/account')).body.totpLoginRequired).toBe(true);
    expect((await patch({ required: false, code: await code() })).status).toBe(200);
    expect((await admin.get('/api/account')).body).toMatchObject({
      totpEnabled: true,
      totpLoginRequired: false,
    });

    const visitor = new Client('198.51.100.32');
    expect((await login(visitor)).body.status).toBe('ok');
    expect((await edLogin(new Client('198.51.100.33'), ed)).body.status).toBe('ok');
    expect(await googleLogin(new Client('198.51.100.34'))).toBe('/');
    expect((await visitor.get('/api/admin/users')).body.error.code).toBe('admin_locked');

    // Réactiver ne demande pas de code.
    expect((await patch({ required: true })).status).toBe(200);
    expect((await login(new Client('198.51.100.35'))).body.status).toBe('totp_required');
  });

  it('ne se désactive que pour un admin', async () => {
    const ed = newEdState();
    mock = installFetchMock(edHandler(ed));
    await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.36');
    await bob.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    await secureAdmin('bob', { skipLogin: true, unlock: false });
    expect((await bob.patch('/api/account/totp/login', { required: true })).status).toBe(403);
    // Un ancien admin qui avait désactivé la demande la retrouve en redevenant utilisateur.
    expect((await edLogin(new Client('198.51.100.37'), ed)).body.status).toBe('totp_required');
    const res = await new Client('198.51.100.38').post('/api/auth/login', {
      username: 'bob',
      password: PASSWORD,
    });
    expect(res.body.status).toBe('totp_required');
  });
});

describe('récupération d’un admin seul (README, dépannage)', () => {
  it('un lien de réinitialisation efface le TOTP, à ajouter de nouveau', async () => {
    await lockedAdmin();
    const inv = await createInvitation(env, {
      kind: 'reset',
      createdBy: null,
      targetUserId: await userIdOf('admin'),
    });
    const c = new Client('198.51.100.40');
    expect(
      (await c.post('/api/auth/reset-password', { token: inv.token, password: PASSWORD })).status,
    ).toBe(200);
    expect((await login(c)).body.status).toBe('ok');
    expect((await sessionUser(c)).totpSetupRequired).toBe(true);
  });
});
