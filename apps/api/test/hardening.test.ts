/** Non-régression de l'audit de sécurité de décembre 2026. */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptJson } from '../src/lib/crypto';
import { currentStep, totpAt } from '../src/lib/totp';
import { getIdentity } from '../src/db/users';
import { writeEdCache } from '../src/services/ed-cache';
import {
  forgetEdPassword,
  gradeContext,
  markEdExpired,
  persistEdImport,
  readEdData,
  saveEdToken,
} from '../src/services/ed';
import { createInvitation } from '../src/services/invitations';
import { getPasswordIdentity } from '../src/services/accounts';
import { reencrypt } from '../src/services/reencrypt';
import {
  ADMIN_TOTP_SECRET,
  bootstrapAdmin,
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
  type EdMockState,
} from './mocks';

let ed: EdMockState;
let mock: ReturnType<typeof installFetchMock>;

beforeEach(async () => {
  await resetDb();
  ed = newEdState();
  mock = installFetchMock(compose(edHandler(ed), googleOAuthHandler(newGoogleState())));
});
afterEach(() => mock.restore());

const creds = () => ({ identifiant: ed.identifiant, password: ed.password });
const count = async (table: string) =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

/** Admin avec TOTP, demandé aussi à la connexion (`bootstrapAdmin` désactive cette demande). */
async function askTotpAtLogin(): Promise<string> {
  await secureAdmin('admin', { skipLogin: false });
  return ADMIN_TOTP_SECRET;
}

describe('double authentification : exigée par toutes les méthodes de connexion', () => {
  it('École Directe', async () => {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link', creds());
    const secret = await askTotpAtLogin();

    const c = new Client('198.51.100.10');
    const first = await c.post('/api/auth/ecoledirecte/login', creds());
    expect(first.body.status).toBe('totp_required');
    expect((await c.get('/api/account')).status).toBe(401);

    const ok = await c.post('/api/auth/login/totp', {
      challengeId: first.body.challengeId,
      code: await totpAt(secret, currentStep() + 1),
    });
    expect(ok.body.status).toBe('ok');
    expect((await c.get('/api/account')).status).toBe(200);
    const session = await env.DB.prepare(
      'SELECT method FROM sessions ORDER BY created_at_ts DESC, rowid DESC',
    ).first<{ method: string }>();
    expect(session?.method).toBe('ecoledirecte');
  });

  it('École Directe après un QCM', async () => {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link', creds());
    await askTotpAtLogin();
    ed.requireMfa = true;
    const c = new Client('198.51.100.11');
    const start = await c.post('/api/auth/ecoledirecte/login', creds());
    const res = await c.post('/api/auth/ecoledirecte/mfa', {
      challengeId: start.body.challengeId,
      choice: 1,
      password: ed.password,
    });
    expect(res.body.status).toBe('totp_required');
    expect((await c.get('/api/account')).status).toBe(401);
  });

  it('Google : jeton de l’étape dans le fragment, jamais dans l’URL envoyée au serveur', async () => {
    const admin = await bootstrapAdmin('admin');
    await connectGoogle(admin, null);
    const secret = await askTotpAtLogin();

    const c = new Client('198.51.100.12');
    const start = await c.raw('GET', '/api/auth/google/login');
    const state = new URL(start.headers.get('Location')!).searchParams.get('state')!;
    const back = await c.raw('GET', `/api/auth/google/callback?code=auth-code&state=${state}`);
    const challengeId = /^\/login#totp=(.+)$/.exec(back.headers.get('Location')!)?.[1];
    expect(challengeId).toBeTruthy();
    expect((await c.get('/api/account')).status).toBe(401);
    const ok = await c.post('/api/auth/login/totp', {
      challengeId,
      code: await totpAt(secret, currentStep() + 1),
    });
    expect(ok.status).toBe(200);
    expect((await c.get('/api/account')).status).toBe(200);
  });
});

describe('codes TOTP : nombre d’essais', () => {
  const login = async (ip: string) =>
    (await new Client(ip).post('/api/auth/login', { username: 'admin', password: PASSWORD })).body
      .challengeId as string;

  it('des essais en parallèle ne dépassent pas le maximum', async () => {
    await bootstrapAdmin('admin');
    await askTotpAtLogin();
    const challengeId = await login('198.51.100.20');
    const clients = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const c = new Client(`198.51.101.${i}`);
        await c.refreshCsrf();
        return c;
      }),
    );
    await Promise.all(
      clients.map((c) => c.post('/api/auth/login/totp', { challengeId, code: '000000' })),
    );
    const verified = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM logs WHERE event = 'login_failed' AND detail LIKE '%bad_totp%'",
    ).first<{ n: number }>();
    expect(verified!.n).toBe(5);
  });

  it('limite par compte, même en changeant d’adresse IP et d’étape', async () => {
    await bootstrapAdmin('admin');
    await askTotpAtLogin();
    const statuses: number[] = [];
    for (let round = 0; round < 3; round++) {
      const challengeId = await login(`198.51.100.${30 + round}`);
      for (let i = 0; i < 4; i++) {
        const c = new Client(`198.51.102.${round * 10 + i}`);
        statuses.push(
          (await c.post('/api/auth/login/totp', { challengeId, code: '000000' })).status,
        );
      }
    }
    expect(statuses.filter((s) => s === 401)).toHaveLength(10);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('un même code envoyé deux fois en même temps n’ouvre qu’une session', async () => {
    await bootstrapAdmin('admin');
    const secret = await askTotpAtLogin();
    const code = await totpAt(secret, currentStep() + 1);
    const ids = [await login('198.51.100.40'), await login('198.51.100.41')];
    const clients = [new Client('198.51.100.42'), new Client('198.51.100.43')];
    await Promise.all(clients.map((c) => c.refreshCsrf()));
    const res = await Promise.all(
      clients.map((c, i) => c.post('/api/auth/login/totp', { challengeId: ids[i], code })),
    );
    expect(res.map((r) => r.status).sort()).toEqual([200, 401]);
  });
});

describe('liens créés par un administrateur', () => {
  async function secondAdmin() {
    const admin = await bootstrapAdmin('admin');
    const eve = await registerUser('eve', '198.51.100.50');
    const id = await userIdOf('eve');
    await admin.patch(`/api/admin/users/${id}/role`, { role: 'admin' });
    await signIn(eve, 'eve');
    await secureAdmin('eve');
    const res = await eve.post('/api/admin/invitations', { role: 'admin', ttlHours: 168 });
    return { admin, id, token: (res.body.url as string).split('/invite/')[1]! };
  }
  const use = async (token: string) =>
    (await new Client('198.51.100.51').get(`/api/auth/invitation/${token}`)).status;

  it('valables tant qu’il est administrateur actif', async () => {
    const { token } = await secondAdmin();
    expect(await use(token)).toBe(200);
  });

  it.each(['deactivate', 'demote', 'delete'])('annulés : %s', async (action) => {
    const { admin, id, token } = await secondAdmin();
    if (action === 'deactivate') await admin.post(`/api/admin/users/${id}/deactivate`);
    if (action === 'demote') await admin.patch(`/api/admin/users/${id}/role`, { role: 'user' });
    if (action === 'delete') await admin.del(`/api/admin/users/${id}`);
    expect(await use(token)).toBe(404);
    // Une réactivation ne les fait pas revenir.
    if (action === 'deactivate') await admin.post(`/api/admin/users/${id}/reactivate`);
    expect(await use(token)).toBe(404);
  });

  it('refusés si le compte a été désactivé sans passer par l’administration', async () => {
    const { id, token } = await secondAdmin();
    await env.DB.prepare('UPDATE users SET active = 0 WHERE id = ?').bind(id).run();
    expect(await use(token)).toBe(404);
  });

  it('réinitialisation : un seul lien valable, annulé par un changement de mot de passe', async () => {
    const admin = await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.52');
    const id = await userIdOf('bob');
    const issue = async () =>
      ((await admin.post(`/api/admin/users/${id}/reset-password`)).body.url as string).split(
        '/invite/',
      )[1]!;
    const first = await issue();
    const second = await issue();
    expect(await use(first)).toBe(404);
    expect(await use(second)).toBe(200);
    await bob.post('/api/account/password', {
      currentPassword: PASSWORD,
      newPassword: 'nouveau-mot-de-passe-1',
    });
    expect(await use(second)).toBe(404);
  });
});

describe('détacher un compte supprime ses données', () => {
  async function linked() {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link', creds());
    await connectGoogle(admin, 'gmail');
    const userId = await userIdOf('admin');
    expect((await admin.post('/api/ecoledirecte/sync')).status).toBe(200);
    await writeEdCache(env, userId, 4242, 'notes:', { a: 1 });
    await env.DB.prepare(
      "INSERT INTO gmail_messages (user_id, id, subject) VALUES (?, 'm1', 'Objet')",
    )
      .bind(userId)
      .run();
    await env.DB.prepare(
      "INSERT INTO gmail_labels (user_id, id, name, type) VALUES (?, 'Label_1', 'Perso', 'user')",
    )
      .bind(userId)
      .run();
    expect(await count('ed_grades')).toBeGreaterThan(0);
    const identities = (await admin.get('/api/account')).body.identities as {
      id: string;
      provider: string;
    }[];
    return { admin, userId, idOf: (p: string) => identities.find((i) => i.provider === p)!.id };
  }

  it('depuis les paramètres', async () => {
    const { admin, idOf } = await linked();
    await admin.del(`/api/account/identities/${idOf('ecoledirecte')}`);
    expect([await count('ed_grades'), await count('ed_cache')]).toEqual([0, 0]);
    expect(await count('gmail_messages')).toBe(1);
    await admin.del(`/api/account/identities/${idOf('google')}`);
    expect([await count('gmail_messages'), await count('sync_state')]).toEqual([0, 0]);
    expect(await count('gmail_labels')).toBe(0);
  });

  it('en retirant l’accès aux API Google', async () => {
    const { admin } = await linked();
    await admin.post('/api/google/revoke');
    expect([await count('gmail_messages'), await count('gmail_labels')]).toEqual([0, 0]);
  });

  it('une synchronisation encore en cours n’enregistre plus rien', async () => {
    const { admin, userId, idOf } = await linked();
    await admin.del(`/api/account/identities/${idOf('ecoledirecte')}`);
    const grade = {
      id: 1,
      subject: 'Maths',
      title: 'DS',
      date: '2026-12-01',
      value: '12',
      outOf: '20',
      coef: '1',
      classAverage: null,
      skills: [],
    };
    await persistEdImport(env, userId, 4242, [], [grade as never]);
    expect(await count('ed_grades')).toBe(0);
  });

  it('migration 0018 : efface les restes déjà en base, garde les comptes rattachés', async () => {
    const { userId } = await linked();
    const bob = await registerUser('bob', '198.51.100.60').then(() => userIdOf('bob'));
    await env.DB.prepare(
      "INSERT INTO ed_grades (user_id, ref, student_id, data_enc, updated_at) VALUES (?, 'x', '1', ?, '2026-01-01')",
    )
      .bind(bob, await encryptJson(env, `ed-grade:${bob}`, {}))
      .run();
    await env.DB.prepare("INSERT INTO gmail_messages (user_id, id) VALUES (?, 'm2')")
      .bind(bob)
      .run();
    const migration = env.TEST_MIGRATIONS.find((m) => m.name === '0018_unlinked_data.sql')!;
    for (const q of migration.queries) await env.DB.prepare(q).run();
    for (const table of ['ed_grades', 'gmail_messages']) {
      const rows = await env.DB.prepare(`SELECT DISTINCT user_id FROM ${table}`).all();
      expect(rows.results).toEqual([{ user_id: userId }]);
    }
  });
});

describe('mot de passe École Directe oublié', () => {
  async function saved() {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link', { ...creds(), rememberPassword: true });
    const userId = await userIdOf('admin');
    const read = async () => readEdData(env, (await getIdentity(env.DB, userId, 'ecoledirecte'))!);
    const { id } = (await getIdentity(env.DB, userId, 'ecoledirecte'))!;
    expect((await read()).credentials).toBeTruthy();
    return { admin, userId, id, read };
  }

  it('n’est pas réenregistré par une requête commencée avant', async () => {
    const { admin, userId, id, read } = await saved();
    const before = await read();
    await forgetEdPassword(env, userId);
    await saveEdToken(env, id, 'jeton-suivant');
    await markEdExpired(env, id, 'jeton-suivant');
    expect(await read()).toMatchObject({ token: 'jeton-suivant', needsReauth: true });
    expect((await read()).credentials).toBeUndefined();
    expect(before.credentials).toBeTruthy();
    expect((await admin.get('/api/ecoledirecte/status')).body.passwordSaved).toBe(false);
  });

  it('reste oublié avec des jetons renouvelés en parallèle', async () => {
    const { userId, id, read } = await saved();
    await Promise.all([
      ...Array.from({ length: 6 }, (_, i) => saveEdToken(env, id, `jeton-${i}`)),
      forgetEdPassword(env, userId),
    ]);
    expect((await read()).credentials).toBeUndefined();
    expect((await read()).token).toMatch(/^jeton-/);
  });

  it('un ancien jeton expiré ne bloque pas une session renouvelée', async () => {
    const { id, read } = await saved();
    await saveEdToken(env, id, 'jeton-neuf');
    await markEdExpired(env, id, 'jeton-ancien');
    expect((await read()).needsReauth).toBe(false);
  });
});

describe('créer un premier mot de passe', () => {
  it('demande une connexion récente', async () => {
    const inv = await createInvitation(env, { kind: 'invite', createdBy: null });
    const c = new Client('198.51.100.70');
    const reg = await c.post('/api/auth/ecoledirecte/register', {
      ...creds(),
      token: inv.token,
      acceptPrivacy: true,
    });
    expect(reg.status).toBe(201);
    const body = { username: 'camille', newPassword: 'nouveau-mot-de-passe-1' };
    await env.DB.prepare('UPDATE sessions SET created_at_ts = created_at_ts - 3600').run();
    const old = await c.post('/api/account/password', body);
    expect([old.status, old.body.error.code]).toEqual([403, 'recent_login_required']);

    const again = new Client('198.51.100.71');
    await again.post('/api/auth/ecoledirecte/login', creds());
    expect((await again.post('/api/account/password', body)).status).toBe(200);
  });
});

/** Copie du cookie de session, comme sur un appareil laissé ouvert ou après un vol. */
function steal(owner: Client): Client {
  const thief = new Client('192.0.2.66');
  thief.cookies = new Map(owner.cookies);
  return thief;
}
const ageSessions = () =>
  env.DB.prepare(
    'UPDATE sessions SET created_at_ts = created_at_ts - 7200, reauth_at_ts = NULL',
  ).run();
const refusal = (r: { status: number; body: any }) => [r.status, r.body.error?.code];
const REAUTH = [403, 'password_confirmation_required'];
const identityId = async (c: Client, provider: string) =>
  (await c.get('/api/account')).body.identities.find((i: any) => i.provider === provider)?.id;

describe('session volée : aucun accès durable', () => {
  it('rattacher, détacher et activer le TOTP demandent une connexion récente', async () => {
    const owner = await registerUser('alice');
    await connectGoogle(owner, null);
    await ageSessions();
    const thief = steal(owner);
    expect(refusal(await thief.post('/api/ecoledirecte/link', creds()))).toEqual(REAUTH);
    expect(refusal(await thief.post('/api/account/totp/setup'))).toEqual(REAUTH);
    expect(refusal(await thief.post('/api/account/totp/enable', { code: '123456' }))).toEqual(
      REAUTH,
    );
    for (const provider of ['google', 'password']) {
      const id = await identityId(thief, provider);
      expect(refusal(await thief.del(`/api/account/identities/${id}`))).toEqual(REAUTH);
    }
    // Google déjà rattaché : ajouter une autorisation ne crée pas d'accès au compte.
    expect((await thief.post('/api/google/connect', { feature: 'calendar' })).status).toBe(200);

    const bob = await registerUser('bob');
    await ageSessions();
    expect(refusal(await steal(bob).post('/api/google/connect', { feature: null }))).toEqual(
      REAUTH,
    );
  });

  it('le mot de passe rouvre ces actions, un mauvais mot de passe non', async () => {
    const owner = await registerUser('alice');
    await ageSessions();
    expect(refusal(await owner.post('/api/account/reauth', { password: 'faux' }))).toEqual([
      400,
      'invalid_password',
    ]);
    expect(refusal(await owner.post('/api/account/totp/setup'))).toEqual(REAUTH);
    expect((await owner.post('/api/account/reauth', { password: PASSWORD })).status).toBe(200);
    expect((await owner.post('/api/account/totp/setup')).status).toBe(200);
    expect((await owner.post('/api/ecoledirecte/link', creds())).status).toBe(200);
  });

  it('sans mot de passe Panel : il faut se reconnecter', async () => {
    const owner = await registerUser('alice');
    await owner.post('/api/ecoledirecte/link', creds());
    await owner.del(`/api/account/identities/${await identityId(owner, 'password')}`);
    await ageSessions();
    expect(refusal(await owner.post('/api/google/connect', { feature: null }))).toEqual([
      403,
      'recent_login_required',
    ]);
  });

  it('un retour de Google trop tardif ne rattache rien', async () => {
    const owner = await registerUser('alice');
    const { url } = (await owner.post('/api/google/connect', { feature: null })).body;
    await ageSessions();
    const state = new URL(url).searchParams.get('state')!;
    const res = await owner.raw('GET', `/api/auth/google/callback?code=x&state=${state}`);
    expect(res.headers.get('Location')).toContain('password_confirmation_required');
    expect(await identityId(owner, 'google')).toBeUndefined();
  });

  it('le mot de passe ne se détache pas tant que le TOTP en dépend', async () => {
    const owner = await registerUser('alice');
    await connectGoogle(owner, null);
    const { secret } = (await owner.post('/api/account/totp/setup')).body;
    await owner.post('/api/account/totp/enable', { code: await totpAt(secret, currentStep()) });
    const id = await identityId(owner, 'password');
    expect(refusal(await owner.del(`/api/account/identities/${id}`))).toEqual([
      409,
      'totp_enabled',
    ]);
  });

  it('changer de mot de passe ferme aussi les copies de la session en cours', async () => {
    const owner = await registerUser('alice');
    const thief = steal(owner);
    const change = await owner.post('/api/account/password', {
      currentPassword: PASSWORD,
      newPassword: 'nouveau-mot-de-passe-1',
    });
    expect(change.status).toBe(200);
    expect((await owner.get('/api/account')).status).toBe(200);
    expect((await thief.get('/api/account')).status).toBe(401);
  });

  it('changer de rôle ferme les sessions ouvertes avant', async () => {
    const admin = await bootstrapAdmin('admin');
    const alice = await registerUser('alice');
    const url = `/api/admin/users/${await userIdOf('alice')}/role`;
    expect((await admin.patch(url, { role: 'admin' })).status).toBe(200);
    expect((await alice.get('/api/account')).status).toBe(401);
  });

  it('la réinitialisation montre les méthodes rattachées et détache celles choisies', async () => {
    const owner = await registerUser('alice');
    await connectGoogle(owner, null);
    await owner.post('/api/ecoledirecte/link', creds());
    const inv = await createInvitation(env, {
      kind: 'reset',
      createdBy: null,
      targetUserId: await userIdOf('alice'),
    });
    const c = new Client('198.51.100.80');
    const { identities } = (await c.get(`/api/auth/invitation/${inv.token}`)).body;
    expect(identities.map((i: any) => i.provider).sort()).toEqual(['ecoledirecte', 'google']);
    const reset = await c.post('/api/auth/reset-password', {
      token: inv.token,
      password: 'nouveau-mot-de-passe-1',
      unlink: [identities.find((i: any) => i.provider === 'google').id],
    });
    expect(reset.status).toBe(200);
    const left = await env.DB.prepare('SELECT provider FROM identities ORDER BY provider').all();
    expect(left.results.map((r) => r.provider)).toEqual(['ecoledirecte', 'password']);
  });
});

describe('École Directe : type de compte', () => {
  const family = () => {
    ed.identifiant = 'famille.martin';
    ed.typeCompte = '1';
    ed.students = [{ id: 9, prenom: 'Zoé', nom: 'Martin' }];
  };
  const login = () => new Client('198.51.100.90').post('/api/auth/ecoledirecte/login', creds());
  const toLegacy = () =>
    env.DB.prepare(
      "UPDATE identities SET provider_subject = '4242' WHERE provider = 'ecoledirecte'",
    ).run();
  const subject = async () =>
    (await getIdentity(env.DB, await userIdOf('alice'), 'ecoledirecte'))!.provider_subject;

  it('une famille de même numéro n’ouvre pas le compte de l’élève, même sur une ancienne ligne', async () => {
    const alice = await registerUser('alice');
    await alice.post('/api/ecoledirecte/link', creds());
    expect(await subject()).toBe('E:4242');
    family();
    expect(refusal(await login())).toEqual([401, 'ed_not_linked']);
    await toLegacy();
    expect(refusal(await login())).toEqual([401, 'ed_not_linked']);
    // Les deux comptes peuvent être rattachés, chacun au sien.
    const bob = await registerUser('bob');
    expect((await bob.post('/api/ecoledirecte/link', creds())).status).toBe(200);
  });

  it('une ancienne ligne du même type est reconnue et mise à jour', async () => {
    const alice = await registerUser('alice');
    await alice.post('/api/ecoledirecte/link', creds());
    await toLegacy();
    expect((await login()).body.status).toBe('ok');
    expect(await subject()).toBe('E:4242');
    await toLegacy();
    expect((await alice.post('/api/ecoledirecte/link', creds())).status).toBe(200);
  });
});

describe('limites de tentatives', () => {
  // Horloge figée : un changement de fenêtre (toutes les 10 min) pendant le test remettrait les compteurs à zéro.
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());

  const attempt = (ip: string, username: string) =>
    new Client(ip).post('/api/auth/login', { username, password: 'faux-faux-faux' });

  it('IPv6 : tout le réseau /64 partage la même limite', async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await attempt(`2001:db8:1:2::${i + 1}`, `u${i}`)).status;
    expect(last).toBe(429);
    expect((await attempt('2001:db8:1:3::1', 'u0')).status).toBe(401);
  }, 30_000);

  it('une tentative bloquée n’écrit plus rien et n’use pas la limite d’un compte', async () => {
    const ip = '192.0.2.91';
    for (let i = 0; i < 31; i++) await attempt(ip, `u${i}`);
    const before = [await count('rate_limits'), await count('logs')];
    for (let i = 0; i < 9; i++) await attempt(ip, 'alice');
    expect([await count('rate_limits'), await count('logs')]).toEqual(before);
  }, 30_000);

  it('refuse les requêtes trop volumineuses', async () => {
    const r = await new Client().post('/api/auth/login', {
      username: 'a',
      password: 'b',
      pad: 'x'.repeat(1_100_000),
    });
    expect(refusal(r)).toEqual([413, 'body_too_large']);
  });
});

describe('dernier administrateur', () => {
  it('deux retraits simultanés en laissent un', async () => {
    const a = await bootstrapAdmin('admin');
    const b = await registerUser('alice');
    const [idA, idB] = [await userIdOf('admin'), await userIdOf('alice')];
    await env.DB.prepare("UPDATE users SET role = 'admin'").run();
    await secureAdmin('alice');
    await Promise.all([
      a.patch(`/api/admin/users/${idB}/role`, { role: 'user' }),
      b.patch(`/api/admin/users/${idA}/role`, { role: 'user' }),
    ]);
    const left = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1",
    ).first<{ n: number }>();
    expect(left?.n).toBe(1);
  });
});

describe('changement de clé de chiffrement', () => {
  it('rechiffre les données durables ; l’ancienne clé n’est alors plus nécessaire', async () => {
    const alice = await registerUser('alice');
    const userId = await userIdOf('alice');
    await alice.post('/api/ecoledirecte/link', creds());
    await env.DB.prepare(
      "UPDATE identities SET provider_subject = '4242' WHERE provider = 'ecoledirecte'",
    ).run();
    await env.DB.prepare(
      "INSERT INTO ed_grades (user_id, ref, student_id, data_enc, updated_at) VALUES (?, 'x', '1', ?, '2026-01-01'), (?, 'y', '1', 'v1.illisible.illisible', '2026-01-01')",
    )
      .bind(userId, await encryptJson(env, gradeContext(userId), { subject: 'MATHS' }), userId)
      .run();

    const next = btoa('n'.repeat(32));
    const during = { ...env, ENCRYPTION_KEY: next, ENCRYPTION_KEY_PREVIOUS: env.ENCRYPTION_KEY };
    expect(await reencrypt(during)).toEqual({ done: 3, unreadable: 1 });
    expect(await reencrypt(during)).toEqual({ done: 0, unreadable: 1 });

    const after = { ...env, ENCRYPTION_KEY: next };
    const identity = (await getIdentity(env.DB, userId, 'ecoledirecte'))!;
    expect(identity.provider_subject).toBe('E:4242');
    expect((await readEdData(after, identity)).accountId).toBe(4242);
    expect((await getPasswordIdentity(after, userId))?.data.hash).toMatch(/^pbkdf2/);
  });
});
