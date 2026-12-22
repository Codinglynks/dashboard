/** Non-régression de l'audit de sécurité de décembre 2026. */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encryptJson } from '../src/lib/crypto';
import { currentStep, totpAt } from '../src/lib/totp';
import { getIdentity } from '../src/db/users';
import { writeEdCache } from '../src/services/ed-cache';
import {
  forgetEdPassword,
  markEdExpired,
  persistEdImport,
  readEdData,
  saveEdToken,
} from '../src/services/ed';
import { createInvitation } from '../src/services/invitations';
import {
  bootstrapAdmin,
  Client,
  connectGoogle,
  PASSWORD,
  registerUser,
  resetDb,
  userIdOf,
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

async function enableTotp(client: Client): Promise<string> {
  const { secret } = (await client.post('/api/account/totp/setup')).body;
  const res = await client.post('/api/account/totp/enable', {
    code: await totpAt(secret, currentStep()),
  });
  expect(res.status).toBe(200);
  return secret;
}

describe('double authentification : exigée par toutes les méthodes de connexion', () => {
  it('École Directe', async () => {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link', creds());
    const secret = await enableTotp(admin);

    const c = new Client('198.51.100.10');
    const first = await c.post('/api/auth/ecoledirecte/login', creds());
    expect(first.body.status).toBe('totp_required');
    expect((await c.get('/api/admin/users')).status).toBe(401);

    const ok = await c.post('/api/auth/login/totp', {
      challengeId: first.body.challengeId,
      code: await totpAt(secret, currentStep() + 1),
    });
    expect(ok.body.status).toBe('ok');
    expect((await c.get('/api/admin/users')).status).toBe(200);
    const session = await env.DB.prepare(
      'SELECT method FROM sessions ORDER BY created_at_ts DESC, rowid DESC',
    ).first<{ method: string }>();
    expect(session?.method).toBe('ecoledirecte');
  });

  it('École Directe après un QCM', async () => {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link', creds());
    await enableTotp(admin);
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
    const secret = await enableTotp(admin);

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
    const admin = await bootstrapAdmin('admin');
    await enableTotp(admin);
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
    const admin = await bootstrapAdmin('admin');
    await enableTotp(admin);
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
    const admin = await bootstrapAdmin('admin');
    const secret = await enableTotp(admin);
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
      .bind(bob, await encryptJson(env.ENCRYPTION_KEY, {}))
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
