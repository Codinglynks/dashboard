import { env } from 'cloudflare:test';
import {
  APP_NEED_REFRESH_HEADER,
  APP_REFRESH_TOKEN_HEADER,
  PRIVACY_POLICY_VERSION,
} from '@panel/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encryptJson } from '../src/lib/crypto';
import { currentStep, totpAt } from '../src/lib/totp';
import {
  bootstrapAdmin,
  bootstrapRawAdmin,
  Client,
  connectGoogle,
  PASSWORD,
  registerUser,
  resetDb,
  secureAdmin,
  unlockSessions,
  userIdOf,
  signIn,
} from './helpers';
import {
  calendarHandler,
  compose,
  edHandler,
  gmailHandler,
  googleOAuthHandler,
  installFetchMock,
  newCalendarState,
  newEdState,
  newGmailState,
  newGoogleState,
  SCOPE,
} from './mocks';

let mock: ReturnType<typeof installFetchMock> | undefined;
afterEach(() => mock?.restore());
beforeEach(async () => {
  await resetDb();
  mock = undefined;
});

const tokenFromUrl = (url: string) => url.split('/invite/')[1]!;

// PNG 1 × 1 valide, pour vérifier que la photo d'un compte supprimé disparaît aussi.
const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('contrôle d’accès', () => {
  it('refuse les non-admins et les anonymes', async () => {
    await bootstrapAdmin('admin');
    const user = await registerUser('bob', '198.51.100.100');
    const anon = new Client('198.51.100.101');
    for (const path of [
      '/api/admin/users',
      '/api/admin/logs',
      '/api/admin/audit',
      '/api/admin/invitations',
      '/api/admin/sync-status',
    ]) {
      expect((await user.get(path)).status).toBe(403);
      expect((await anon.get(path)).status).toBe(401);
    }
    expect((await user.post('/api/admin/invitations', {})).status).toBe(403);
  });

  it('un changement de rôle ferme aussitôt les sessions en cours', async () => {
    const admin = await bootstrapAdmin('admin');
    const other = await registerUser('bob', '198.51.100.102');
    const users = (await admin.get('/api/admin/users')).body.users;
    const bobId = users.find((u: any) => u.displayName === 'bob').id;
    expect((await admin.patch(`/api/admin/users/${bobId}/role`, { role: 'admin' })).status).toBe(
      200,
    );
    expect((await other.get('/api/account')).status).toBe(401);
    await signIn(other, 'bob');
    await secureAdmin('bob');
    expect((await other.get('/api/admin/users')).status).toBe(200);
    expect((await admin.patch(`/api/admin/users/${bobId}/role`, { role: 'user' })).status).toBe(
      200,
    );
    expect((await other.get('/api/account')).status).toBe(401);
  });

  it('expose la dernière activité et l’acceptation de la politique de confidentialité', async () => {
    const admin = await bootstrapAdmin('admin');
    await registerUser('bob', '198.51.100.103');
    const users = (await admin.get('/api/admin/users')).body.users;
    const bob = users.find((u: any) => u.displayName === 'bob');
    expect(Date.parse(bob.lastSeenAt)).not.toBeNaN();
    expect(Date.parse(bob.privacyAcceptedAt)).not.toBeNaN();
    expect(bob.privacyVersion).toBe(PRIVACY_POLICY_VERSION);
  });
});

describe('invitations', () => {
  it('génère un lien à usage unique qui permet de créer un compte', async () => {
    const admin = await bootstrapAdmin('admin');
    const res = await admin.post('/api/admin/invitations', {
      role: 'user',
      note: 'Camille',
      ttlHours: 24,
    });
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(/^https:\/\/panel\.test\/invite\/.{20,}/);

    const pending = await admin.get('/api/admin/invitations');
    expect(pending.body.invitations).toHaveLength(1);
    expect(JSON.stringify(pending.body)).not.toContain(tokenFromUrl(res.body.url)); // le jeton n'est jamais relisible

    const c = new Client('198.51.100.110');
    const reg = await c.post('/api/auth/register', {
      token: tokenFromUrl(res.body.url),
      username: 'camille',
      password: PASSWORD,
      displayName: 'Camille',
      acceptPrivacy: true,
    });
    expect(reg.status).toBe(201);
    expect((await c.get('/api/auth/session')).body.user.role).toBe('user');
    expect((await admin.get('/api/admin/invitations')).body.invitations).toHaveLength(0);
    expect((await admin.get('/api/admin/users')).body.users).toHaveLength(2);
  });

  it('peut être révoquée avant usage', async () => {
    const admin = await bootstrapAdmin('admin');
    const res = await admin.post('/api/admin/invitations', {});
    const [inv] = (await admin.get('/api/admin/invitations')).body.invitations;
    expect((await admin.del(`/api/admin/invitations/${inv.id}`)).status).toBe(200);
    const reg = await new Client('198.51.100.111').post('/api/auth/register', {
      token: tokenFromUrl(res.body.url),
      username: 'zoe',
      password: PASSWORD,
      displayName: 'Zoé',
      acceptPrivacy: true,
    });
    expect(reg.status).toBe(404);
  });
});

describe('gestion des comptes', () => {
  it('désactive (sessions coupées, connexion refusée) puis réactive', async () => {
    const admin = await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.120');
    const bobId = (await admin.get('/api/admin/users')).body.users.find(
      (u: any) => u.displayName === 'bob',
    ).id;

    expect((await admin.post(`/api/admin/users/${bobId}/deactivate`)).status).toBe(200);
    expect((await bob.get('/api/account')).status).toBe(401);
    expect(
      (
        await new Client('198.51.100.121').post('/api/auth/login', {
          username: 'bob',
          password: PASSWORD,
        })
      ).status,
    ).toBe(401);

    expect((await admin.post(`/api/admin/users/${bobId}/reactivate`)).status).toBe(200);
    expect(
      (
        await new Client('198.51.100.122').post('/api/auth/login', {
          username: 'bob',
          password: PASSWORD,
        })
      ).status,
    ).toBe(200);
  });

  it('supprime définitivement un compte (données, photo, connexion) et garde la trace en audit', async () => {
    const admin = await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.123');
    const bobId = (await admin.get('/api/admin/users')).body.users.find(
      (u: any) => u.displayName === 'bob',
    ).id;
    await bob.put('/api/account/avatar', { dataUrl: PNG_DATA_URL });

    expect((await admin.del(`/api/admin/users/${bobId}`)).status).toBe(200);

    const users = (await admin.get('/api/admin/users')).body.users;
    expect(users.find((u: any) => u.id === bobId)).toBeUndefined();
    expect((await bob.get('/api/account')).status).toBe(401);
    expect(
      (
        await new Client('198.51.100.124').post('/api/auth/login', {
          username: 'bob',
          password: PASSWORD,
        })
      ).status,
    ).toBe(401);
    const audit = (await admin.get('/api/admin/audit')).body.entries;
    expect(audit.some((e: any) => e.action === 'user_deleted' && e.targetUserId === bobId)).toBe(
      true,
    );
    const left = await env.DB.prepare(
      'SELECT (SELECT COUNT(*) FROM user_avatars WHERE user_id = ?) AS avatars, (SELECT COUNT(*) FROM sessions WHERE user_id = ?) AS sessions',
    )
      .bind(bobId, bobId)
      .first<{ avatars: number; sessions: number }>();
    expect(left).toEqual({ avatars: 0, sessions: 0 });
    expect((await admin.del(`/api/admin/users/${bobId}`)).status).toBe(404);
  });

  it('refuse de supprimer son propre compte', async () => {
    const admin = await bootstrapAdmin('admin');
    const me = (await admin.get('/api/auth/session')).body.user.id;
    const self = await admin.del(`/api/admin/users/${me}`);
    expect(self.status).toBe(409);
    expect(self.body.error.code).toBe('self_action');
    expect((await admin.get('/api/admin/users')).body.users).toHaveLength(1);
  });

  it('protège contre l’auto-désactivation et la perte du dernier admin', async () => {
    const admin = await bootstrapAdmin('admin');
    const me = (await admin.get('/api/auth/session')).body.user.id;
    expect((await admin.post(`/api/admin/users/${me}/deactivate`)).status).toBe(409);
    const demote = await admin.patch(`/api/admin/users/${me}/role`, { role: 'user' });
    expect(demote.status).toBe(409);
    expect(demote.body.error.code).toBe('last_admin');
    expect((await admin.post('/api/admin/users/inconnu/deactivate')).status).toBe(404);
  });

  it('réinitialise un mot de passe via un lien à usage unique (TOTP effacé, sessions révoquées)', async () => {
    const admin = await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.130');
    // Bob active le TOTP
    const setup = await bob.post('/api/account/totp/setup');
    await bob.post('/api/account/totp/enable', {
      code: await totpAt(setup.body.secret, currentStep()),
    });
    const bobId = (await admin.get('/api/admin/users')).body.users.find(
      (u: any) => u.displayName === 'bob',
    ).id;

    const link = await admin.post(`/api/admin/users/${bobId}/reset-password`);
    expect(link.status).toBe(200);
    const token = tokenFromUrl(link.body.url);
    const info = await new Client('198.51.100.131').get(`/api/auth/invitation/${token}`);
    expect(info.body.kind).toBe('reset');

    const done = await new Client('198.51.100.132').post('/api/auth/reset-password', {
      token,
      password: 'tout-nouveau-mot-de-passe',
    });
    expect(done.status).toBe(200);
    expect((await bob.get('/api/account')).status).toBe(401);
    expect(
      (
        await new Client('198.51.100.133').post('/api/auth/login', {
          username: 'bob',
          password: PASSWORD,
        })
      ).status,
    ).toBe(401);
    const login = await new Client('198.51.100.134').post('/api/auth/login', {
      username: 'bob',
      password: 'tout-nouveau-mot-de-passe',
    });
    expect(login.body.status).toBe('ok'); // plus de TOTP : à reconfigurer
    // Le lien est à usage unique.
    const reuse = await new Client('198.51.100.135').post('/api/auth/reset-password', {
      token,
      password: 'encore-un-autre-mdp-1',
    });
    expect(reuse.status).toBe(404);
  });

  it('délie une identité (jamais la dernière)', async () => {
    mock = installFetchMock(googleOAuthHandler(newGoogleState()));
    const admin = await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.140');
    await connectGoogle(bob, null);
    const bobEntry = (await admin.get('/api/admin/users')).body.users.find(
      (u: any) => u.displayName === 'bob',
    );
    expect(bobEntry.identities.map((i: any) => i.provider).sort()).toEqual(['google', 'password']);
    expect(JSON.stringify(bobEntry)).not.toContain('refresh');

    const google = bobEntry.identities.find((i: any) => i.provider === 'google');
    const password = bobEntry.identities.find((i: any) => i.provider === 'password');
    expect(
      (await admin.del(`/api/admin/users/${bobEntry.id}/identities/${google.id}`)).status,
    ).toBe(200);
    const last = await admin.del(`/api/admin/users/${bobEntry.id}/identities/${password.id}`);
    expect(last.status).toBe(409);
  });
});

describe('logs et audit', () => {
  it('journalise les connexions réussies et échouées (méthode, IP, date) avec filtres', async () => {
    const admin = await bootstrapAdmin('admin', '203.0.113.50');
    await new Client('198.51.100.150').post('/api/auth/login', {
      username: 'admin',
      password: 'faux-faux-faux',
    });
    await new Client('198.51.100.151').post('/api/auth/login', {
      username: 'admin',
      password: PASSWORD,
    });

    const failed = await admin.get('/api/admin/logs?category=auth&event=login_failed');
    expect(failed.status).toBe(200);
    expect(failed.body.logs).toHaveLength(1);
    expect(failed.body.logs[0]).toMatchObject({
      level: 'warn',
      method: 'password',
      ip: '198.51.100.150',
      event: 'login_failed',
    });
    expect(failed.body.logs[0].detail).toEqual({ reason: 'bad_credentials' });
    expect(Date.parse(failed.body.logs[0].createdAt)).toBeGreaterThan(0);

    const ok = await admin.get('/api/admin/logs?event=login_success&method=password');
    expect(ok.body.logs.length).toBeGreaterThanOrEqual(2);
    expect(ok.body.logs.some((l: any) => l.ip === '198.51.100.151' && l.userName === 'Admin')).toBe(
      true,
    );

    expect((await admin.get('/api/admin/logs?level=error')).body.logs).toEqual([]);
    expect((await admin.get('/api/admin/logs?category=nope')).status).toBe(400);
  });

  it('pagine par curseur', async () => {
    const admin = await bootstrapAdmin('admin');
    for (let i = 0; i < 5; i++) {
      await new Client(`198.51.100.${160 + i}`).post('/api/auth/login', {
        username: 'x',
        password: 'faux-faux-faux',
      });
    }
    const p1 = await admin.get('/api/admin/logs?limit=3');
    expect(p1.body.logs).toHaveLength(3);
    expect(p1.body.nextBefore).toBe(p1.body.logs[2].id);
    const p2 = await admin.get(`/api/admin/logs?limit=3&before=${p1.body.nextBefore}`);
    expect(p2.body.logs[0].id).toBeLessThan(p1.body.logs[2].id);
  });

  it('journalise les erreurs serveur (500) sans secret', async () => {
    const cal = newCalendarState();
    mock = installFetchMock(
      compose(
        googleOAuthHandler(newGoogleState()),
        // Réponse Calendar malformée : provoque une erreur inattendue côté serveur.
        (call) =>
          call.url.pathname === '/calendar/v3/calendars/primary/events' && call.method === 'GET'
            ? new Response(JSON.stringify({ items: 'oops' }), {
                headers: { 'Content-Type': 'application/json' },
              })
            : undefined,
        calendarHandler(cal),
      ),
    );
    const admin = await bootstrapAdmin('admin');
    await connectGoogle(admin, 'calendar');
    const res = await admin.get('/api/calendar/events');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('internal_error');
    expect(JSON.stringify(res.body)).not.toContain('items');
    const logs = await admin.get('/api/admin/logs?category=server');
    expect(logs.body.logs[0]).toMatchObject({
      event: 'unhandled_error',
      level: 'error',
      userName: 'Admin',
    });
    expect(logs.body.logs[0].detail.path).toBe('/api/calendar/events');
  });

  it('tient un journal d’audit des actions admin', async () => {
    const admin = await bootstrapAdmin('admin', '203.0.113.60');
    const bob = await registerUser('bob', '198.51.100.170');
    const bobId = (await admin.get('/api/admin/users')).body.users.find(
      (u: any) => u.displayName === 'bob',
    ).id;
    await admin.post(`/api/admin/users/${bobId}/deactivate`);
    await admin.post(`/api/admin/users/${bobId}/reactivate`);
    await admin.patch(`/api/admin/users/${bobId}/role`, { role: 'admin' });
    await admin.post(`/api/admin/users/${bobId}/reset-password`);
    await admin.post('/api/admin/invitations', {});
    const audit = await admin.get('/api/admin/audit');
    expect(audit.body.entries.map((e: any) => e.action)).toEqual([
      'invitation_created',
      'password_reset_issued',
      'role_changed',
      'user_reactivated',
      'user_deactivated',
    ]);
    expect(audit.body.entries[2]).toMatchObject({
      actorName: 'Admin',
      targetUserName: 'bob',
      ip: '203.0.113.60',
      detail: { from: 'user', to: 'admin' },
    });
    expect((await bob.get('/api/admin/audit')).status).toBe(401); // sessions révoquées par la désactivation
  });
});

describe('confidentialité', () => {
  it('aucun secret ne se retrouve dans les logs, même après un parcours complet', async () => {
    const SECRET_REFRESH = 'refresh-token-secret-1';
    const google = newGoogleState({
      grantedScope: `openid email profile ${SCOPE.calendarEvents} ${SCOPE.calendarReadonly} ${SCOPE.gmailReadonly}`,
    });
    const ed = newEdState({ requireMfa: true });
    const gmail = newGmailState([
      {
        id: 'mail0001',
        from: 'Secret Sender <sender@example.com>',
        subject: 'Objet ultra confidentiel',
        date: Date.now(),
        unread: true,
        body: 'Corps ultra confidentiel',
      },
    ]);
    mock = installFetchMock(
      compose(
        googleOAuthHandler(google),
        calendarHandler(newCalendarState()),
        gmailHandler(gmail),
        edHandler(ed),
      ),
    );

    const admin = await bootstrapRawAdmin('admin');
    const setup = await admin.post('/api/account/totp/setup');
    await admin.post('/api/account/totp/enable', {
      code: await totpAt(setup.body.secret, currentStep()),
    });
    await unlockSessions(await userIdOf('admin'));
    await connectGoogle(admin, 'calendar');
    await connectGoogle(admin, 'gmail');
    await admin.get('/api/gmail/threads');
    await admin.get('/api/gmail/threads/t-mail0001');
    await admin.post('/api/gmail/messages/mail0001/task');
    const start = await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    await admin.post('/api/ecoledirecte/link/mfa', {
      challengeId: start.body.challengeId,
      choice: 0,
      password: ed.password,
    }); // mauvaise réponse
    const start2 = await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    await admin.post('/api/ecoledirecte/link/mfa', {
      challengeId: start2.body.challengeId,
      choice: 1,
      password: ed.password,
    });
    await admin.post('/api/ecoledirecte/sync');
    await new Client('198.51.100.180').post('/api/auth/login', {
      username: 'admin',
      password: 'MotDePasseSecretXyz1',
    });
    await admin.post('/api/google/revoke');

    const all = JSON.stringify([
      (await env.DB.prepare('SELECT * FROM logs').all()).results,
      (await env.DB.prepare('SELECT * FROM audit_log').all()).results,
      (await admin.get('/api/admin/logs?limit=200')).body,
    ]);
    for (const secret of [
      PASSWORD,
      ed.password,
      'MotDePasseSecretXyz1',
      SECRET_REFRESH,
      'access-1',
      'cn-ok',
      'Objet ultra confidentiel',
      'Corps ultra confidentiel',
      'sender@example.com',
      setup.body.secret,
      'Paris',
      'Lyon',
      'token-1',
      'token-mfa',
    ]) {
      expect(all, `fuite de « ${secret} » dans les logs`).not.toContain(secret);
    }
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM logs').first<{ n: number }>())!.n,
    ).toBeGreaterThan(5);
  });

  it("l'admin ne voit jamais le contenu des données des autres utilisateurs", async () => {
    mock = installFetchMock(
      compose(googleOAuthHandler(newGoogleState()), calendarHandler(newCalendarState())),
    );
    const admin = await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.190');
    await bob.post('/api/tasks', {
      title: 'Secret de Bob : ma tâche privée',
      description: 'Description privée de Bob',
    });
    await connectGoogle(bob, 'calendar');
    await env.DB.prepare(
      "INSERT INTO ed_grades (user_id, ref, student_id, data_enc, updated_at) SELECT id, 'g1', '1', ?, '2026-01-01' FROM users WHERE display_name = 'bob'",
    )
      .bind(
        await encryptJson(env, `ed-grade:${await userIdOf('bob')}`, {
          subject: 'MATIERE-PRIVEE',
          value: '19',
        }),
      )
      .run();

    const dumps: string[] = [];
    for (const path of [
      '/api/admin/users',
      '/api/admin/logs?limit=200',
      '/api/admin/audit',
      '/api/admin/invitations',
      '/api/admin/sync-status',
    ]) {
      const res = await admin.get(path);
      expect(res.status).toBe(200);
      dumps.push(JSON.stringify(res.body));
    }
    const all = dumps.join('\n');
    expect(all).not.toContain('Secret de Bob');
    expect(all).not.toContain('Description privée');
    expect(all).not.toContain('MATIERE-PRIVEE');
    expect(all).not.toContain('data_enc');
    expect(all).not.toContain('refresh-token');
    // Même avec le rôle admin, les routes métier ne renvoient que les données de l'admin lui-même.
    expect((await admin.get('/api/tasks')).body.tasks).toEqual([]);
    expect((await admin.get('/api/ecoledirecte/grades')).body.grades).toEqual([]);
  });
});

describe('ordre de rechargement', () => {
  it('le jeton public change quand un admin envoie un ordre', async () => {
    const admin = await bootstrapAdmin('admin');
    const user = await registerUser('bob', '198.51.100.110');
    const anon = new Client('198.51.100.111');
    const first = (await anon.get('/api/app/refresh')).body.token;
    expect(first).toBe('0');
    expect((await user.post('/api/admin/refresh', {})).status).toBe(403);
    expect((await anon.get('/api/app/refresh')).body.token).toBe(first);
    expect((await admin.post('/api/admin/refresh', {})).status).toBe(200);
    const second = (await anon.get('/api/app/refresh')).body.token;
    expect(second).not.toBe(first);
    await admin.post('/api/admin/refresh', {});
    expect((await anon.get('/api/app/refresh')).body.token).not.toBe(second);
    const audit = (await admin.get('/api/admin/audit')).body.entries;
    expect(audit.filter((a: any) => a.action === 'app_refresh')).toHaveLength(2);
  });

  it('chaque réponse donne le jeton et demande le rechargement aux clients en retard', async () => {
    const admin = await bootstrapAdmin('admin');
    const anon = new Client('198.51.100.112');
    const token = (await anon.raw('GET', '/api/auth/config')).headers.get(APP_REFRESH_TOKEN_HEADER);
    expect(token).toBeTruthy();
    const withToken = { headers: { [APP_REFRESH_TOKEN_HEADER]: token as string } };
    const before = await anon.raw('GET', '/api/auth/config', withToken);
    expect(before.headers.get(APP_NEED_REFRESH_HEADER)).toBeNull();

    await admin.post('/api/admin/refresh', {});
    // Toute réponse, même une erreur, porte l'information.
    const after = await anon.raw('GET', '/api/introuvable', withToken);
    expect(after.status).toBe(404);
    expect(after.headers.get(APP_NEED_REFRESH_HEADER)).toBe('1');
    expect(after.headers.get(APP_REFRESH_TOKEN_HEADER)).not.toBe(token);
  });
});

describe('version Android nécessaire', () => {
  const publish = (versionName: string) =>
    env.ANDROID_RELEASES!.put(
      'release.json',
      JSON.stringify({
        channel: 'release',
        versionName,
        versionCode: 42,
        size: 1,
        sha256: 'a'.repeat(64),
        notes: '',
        publishedAt: '2026-12-01T10:00:00Z',
      }),
    );
  const minimum = async () =>
    (await new Client('198.51.100.120').get('/api/app/android/minimum')).body;

  beforeEach(async () => {
    await env.ANDROID_RELEASES!.delete('release.json');
    await env.DB.prepare("DELETE FROM app_state WHERE key = 'android_minimum'").run();
  });

  it('se règle dans Admin et se lit sans session', async () => {
    const admin = await bootstrapAdmin('admin');
    await publish('1.2.0');
    expect(await minimum()).toEqual({ version: null });
    const set = (version: unknown) => admin.put('/api/admin/android-minimum', { version });
    expect((await set('1.2.0')).status).toBe(200);
    expect(await minimum()).toEqual({ version: '1.2.0' });
    expect((await admin.get('/api/admin/android-minimum')).body).toEqual({
      version: '1.2.0',
      published: '1.2.0',
    });
    expect((await set(null)).status).toBe(200);
    expect(await minimum()).toEqual({ version: null });
    const audit = (await admin.get('/api/admin/audit')).body.entries;
    expect(audit.filter((a: any) => a.action === 'android_minimum')).toHaveLength(2);
  });

  it('refuse une version illisible ou pas encore publiée', async () => {
    const admin = await bootstrapAdmin('admin');
    const set = (version: unknown) => admin.put('/api/admin/android-minimum', { version });
    expect((await set('1.0.0')).body.error.code).toBe('android_unpublished');
    await publish('1.9.0');
    expect((await set('1.10.0')).status).toBe(409);
    for (const version of ['1.2', 'v1.2.0', '1.2.0+abcdef0', '', undefined]) {
      expect((await set(version)).status, String(version)).toBe(400);
    }
    expect(await minimum()).toEqual({ version: null });
  });

  it('est réservée aux administrateurs', async () => {
    await bootstrapAdmin('admin');
    const user = await registerUser('bob', '198.51.100.121');
    expect((await user.get('/api/admin/android-minimum')).status).toBe(403);
    expect((await user.put('/api/admin/android-minimum', { version: null })).status).toBe(403);
  });
});
