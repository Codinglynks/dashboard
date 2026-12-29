import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createInvitation } from '../src/services/invitations';
import { currentStep, totpAt } from '../src/lib/totp';
import {
  bootstrapAdmin,
  bootstrapRawAdmin,
  Client,
  getBootstrapCode,
  PASSWORD,
  resetDb,
} from './helpers';

beforeEach(async () => {
  await resetDb();
});

async function inviteAndRegister(username: string, ip?: string): Promise<Client> {
  const admin = await env.DB.prepare('SELECT id FROM users LIMIT 1').first<{ id: string }>();
  const inv = await createInvitation(env, { kind: 'invite', createdBy: admin?.id ?? null });
  const c = new Client(ip);
  const res = await c.post('/api/auth/register', {
    token: inv.token,
    username,
    password: PASSWORD,
    displayName: username,
    acceptPrivacy: true,
  });
  expect(res.status).toBe(201);
  return c;
}

describe('amorçage du premier admin', () => {
  it('exige le code des logs, crée un admin, puis se verrouille', async () => {
    const c = new Client();
    const code = await getBootstrapCode(c);

    const bad = await c.post('/api/auth/bootstrap', {
      code: 'AAAA-BBBB-CCCC',
      username: 'admin',
      password: PASSWORD,
      displayName: 'Admin',
      acceptPrivacy: true,
    });
    expect(bad.status).toBe(403);

    const ok = await c.post('/api/auth/bootstrap', {
      code,
      username: 'admin',
      password: PASSWORD,
      displayName: 'Admin',
      acceptPrivacy: true,
    });
    expect(ok.status).toBe(201);
    const session = await c.get('/api/auth/session');
    expect(session.body.authenticated).toBe(true);
    expect(session.body.user.role).toBe('admin');

    // « Dernière connexion » : date de création de la session la plus récente, pas l'heure de la requête.
    await env.DB.prepare('UPDATE sessions SET created_at_ts = 1700000000').run();
    const later = await c.get('/api/auth/session');
    expect(later.body.user.lastLoginAt).toBe('2023-11-14T22:13:20.000Z');

    const status = await new Client().get('/api/auth/bootstrap');
    expect(status.body.needsBootstrap).toBe(false);

    // Le code est à usage unique.
    const again = await new Client('198.51.100.7').post('/api/auth/bootstrap', {
      code,
      username: 'admin2',
      password: PASSWORD,
      displayName: 'Admin 2',
      acceptPrivacy: true,
    });
    expect(again.status).toBeGreaterThanOrEqual(400);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it('ne stocke pas le code en clair', async () => {
    const c = new Client();
    const code = await getBootstrapCode(c);
    const rows = await env.DB.prepare('SELECT * FROM bootstrap_codes').all();
    expect(JSON.stringify(rows.results)).not.toContain(code);
    const logs = await env.DB.prepare('SELECT * FROM logs').all();
    expect(JSON.stringify(logs.results)).not.toContain(code);
  });
});

describe('connexion par mot de passe', () => {
  it('connecte, puis déconnecte (la session est détruite)', async () => {
    await bootstrapAdmin('admin');
    const c = new Client();
    const res = await c.post('/api/auth/login', { username: 'Admin', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');

    const setCookie = res.headers.getSetCookie().find((l) => l.startsWith('__Host-session='));
    expect(setCookie).toBeDefined();
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);

    expect((await c.get('/api/account')).status).toBe(200);
    const out = await c.post('/api/auth/logout');
    expect(out.status).toBe(200);
    expect((await c.get('/api/account')).status).toBe(401);
    const sessions = await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions').first<{
      n: number;
    }>();
    expect(sessions?.n).toBe(1); // reste la session du client d'amorçage
  });

  it('refuse un mauvais mot de passe sans révéler si le compte existe', async () => {
    await bootstrapAdmin('admin');
    const a = await new Client().post('/api/auth/login', {
      username: 'admin',
      password: 'faux-faux-faux',
    });
    const b = await new Client().post('/api/auth/login', {
      username: 'inconnu',
      password: 'faux-faux-faux',
    });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body).toEqual(b.body);
  });

  it('applique un rate limit par identifiant, sans bloquer la personne sur un autre réseau', async () => {
    await bootstrapAdmin('admin');
    const attacker = new Client('198.51.100.1');
    let last = 0;
    for (let i = 0; i < 9; i++) {
      last = (
        await attacker.post('/api/auth/login', { username: 'admin', password: 'faux-faux-faux' })
      ).status;
    }
    expect(last).toBe(429);
    const good = { username: 'admin', password: PASSWORD };
    const blocked = await attacker.post('/api/auth/login', good);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBeTruthy();
    expect((await new Client('198.51.100.99').post('/api/auth/login', good)).status).toBe(200);
  });

  it('limite aussi les essais répartis sur beaucoup de réseaux', async () => {
    await bootstrapAdmin('admin');
    const window = Math.floor(Date.now() / 1000);
    await env.DB.prepare('INSERT INTO rate_limits (key, window_start_ts, count) VALUES (?, ?, 100)')
      .bind('login:id:admin', window - (window % 600))
      .run();
    const r = await new Client('198.51.100.2').post('/api/auth/login', {
      username: 'admin',
      password: 'faux-faux-faux',
    });
    expect(r.status).toBe(429);
  });

  it('applique un rate limit par IP', async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) {
      const r = await new Client('192.0.2.50').post('/api/auth/login', {
        username: `user${i}`,
        password: 'faux-faux-faux',
      });
      last = r.status;
    }
    expect(last).toBe(429);
  });

  it('journalise les échecs sans aucun secret', async () => {
    await bootstrapAdmin('admin');
    await new Client().post('/api/auth/login', {
      username: 'admin',
      password: 'mot-de-passe-secret-xyz',
    });
    const logs = await env.DB.prepare("SELECT * FROM logs WHERE event = 'login_failed'").all();
    expect(logs.results.length).toBe(1);
    const dump = JSON.stringify(logs.results);
    expect(dump).not.toContain('mot-de-passe-secret-xyz');
    expect(dump).toContain('"method":"password"');
  });

  it('refuse les comptes désactivés et invalide leurs sessions', async () => {
    const admin = await bootstrapAdmin('admin');
    expect((await admin.get('/api/account')).status).toBe(200);
    await env.DB.prepare('UPDATE users SET active = 0').run();
    expect((await admin.get('/api/account')).status).toBe(401);
    const res = await new Client().post('/api/auth/login', {
      username: 'admin',
      password: PASSWORD,
    });
    expect(res.status).toBe(401);
  });
});

describe('protection CSRF', () => {
  it('refuse une mutation sans jeton, avec un mauvais jeton ou une mauvaise origine', async () => {
    const c = new Client();
    const noToken = await c.post(
      '/api/auth/login',
      { username: 'a', password: 'b' },
      { csrf: false },
    );
    expect(noToken.status).toBe(403);
    expect(noToken.body.error.code).toBe('csrf');

    await c.refreshCsrf();
    const wrong = await c.post(
      '/api/auth/login',
      { username: 'a', password: 'b' },
      { csrf: 'x'.repeat(32) },
    );
    expect(wrong.status).toBe(403);

    const badOrigin = await c.post(
      '/api/auth/login',
      { username: 'a', password: 'b' },
      { origin: 'https://evil.example' },
    );
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.error.code).toBe('bad_origin');
  });

  it("lie le jeton à la session : le jeton d'un autre utilisateur est refusé", async () => {
    const admin = await bootstrapAdmin('admin');
    const other = await inviteAndRegister('bob', '198.51.100.20');
    const bobToken = await other.refreshCsrf();
    // Le cookie csrf d'admin ne correspond pas au jeton de bob.
    const res = await admin.post('/api/account/sessions/revoke-others', {}, { csrf: bobToken });
    expect(res.status).toBe(403);
  });

  it('repose le cookie perdu ou différent de celui de la session', async () => {
    const c = await bootstrapAdmin('admin');
    const token = await c.refreshCsrf();
    const name = [...c.cookies.keys()].find((k) => k.endsWith('csrf'))!;
    for (const path of ['/api/auth/csrf', '/api/auth/session']) {
      for (const cookie of [null, 'x'.repeat(32)]) {
        if (cookie) c.cookies.set(name, cookie);
        else c.cookies.delete(name);
        const revoke = () => c.post('/api/account/sessions/revoke-others', {}, { csrf: token });
        expect((await revoke()).body.error.code).toBe('csrf');
        await c.get(path);
        expect(c.cookies.get(name)).toBe(token);
        expect((await revoke()).status).toBe(200);
      }
    }
    // Cookie déjà bon : rien à reposer.
    expect((await c.raw('GET', '/api/auth/csrf')).headers.getSetCookie()).toEqual([]);
  });
});

describe('double authentification TOTP', () => {
  it('active le TOTP puis l’exige à la connexion', async () => {
    const c = await bootstrapRawAdmin('admin');
    const setup = await c.post('/api/account/totp/setup');
    expect(setup.status).toBe(200);
    const secret = setup.body.secret as string;
    expect(setup.body.otpauthUri).toContain('otpauth://totp/');

    const bad = await c.post('/api/account/totp/enable', { code: '000000' });
    expect(bad.status).toBe(400);
    const step = currentStep();
    const enable = await c.post('/api/account/totp/enable', { code: await totpAt(secret, step) });
    expect(enable.status).toBe(200);
    expect((await c.get('/api/account')).body.totpEnabled).toBe(true);

    const fresh = new Client('198.51.100.30');
    const login = await fresh.post('/api/auth/login', { username: 'admin', password: PASSWORD });
    expect(login.body.status).toBe('totp_required');
    expect((await fresh.get('/api/account')).status).toBe(401);

    const wrong = await fresh.post('/api/auth/login/totp', {
      challengeId: login.body.challengeId,
      code: '123456',
    });
    expect(wrong.status).toBe(401);

    // Le code déjà utilisé à l'activation est refusé (anti-rejeu) ; le pas suivant est accepté.
    const replay = await fresh.post('/api/auth/login/totp', {
      challengeId: login.body.challengeId,
      code: await totpAt(secret, step),
    });
    expect(replay.status).toBe(401);
    const ok = await fresh.post('/api/auth/login/totp', {
      challengeId: login.body.challengeId,
      code: await totpAt(secret, step + 1),
    });
    expect(ok.status).toBe(200);
    expect((await fresh.get('/api/account')).status).toBe(200);

    // Le challenge est à usage unique.
    const reuse = await new Client('198.51.100.31').post('/api/auth/login/totp', {
      challengeId: login.body.challengeId,
      code: await totpAt(secret, step + 1),
    });
    expect(reuse.status).toBe(401);
  });

  it('verrouille le challenge après 5 mauvais codes', async () => {
    const c = await bootstrapRawAdmin('admin');
    const setup = await c.post('/api/account/totp/setup');
    const secret = setup.body.secret as string;
    await c.post('/api/account/totp/enable', { code: await totpAt(secret, currentStep()) });

    const fresh = new Client('198.51.100.40');
    const login = await fresh.post('/api/auth/login', { username: 'admin', password: PASSWORD });
    for (let i = 0; i < 5; i++) {
      await fresh.post('/api/auth/login/totp', {
        challengeId: login.body.challengeId,
        code: '111111',
      });
    }
    const res = await fresh.post('/api/auth/login/totp', {
      challengeId: login.body.challengeId,
      code: await totpAt(secret, currentStep() + 1),
    });
    expect(res.status).toBe(401);
  });
});

describe('invitations', () => {
  it('sont à usage unique et expirent', async () => {
    await bootstrapAdmin('admin');
    const admin = await env.DB.prepare('SELECT id FROM users').first<{ id: string }>();
    const inv = await createInvitation(env, { kind: 'invite', createdBy: admin!.id });

    const info = await new Client().get(`/api/auth/invitation/${inv.token}`);
    expect(info.status).toBe(200);
    expect(info.body.kind).toBe('invite');

    const body = {
      token: inv.token,
      username: 'alice',
      password: PASSWORD,
      displayName: 'Alice',
      acceptPrivacy: true,
    };
    const first = await new Client('198.51.100.60').post('/api/auth/register', body);
    expect(first.status).toBe(201);
    const second = await new Client('198.51.100.61').post('/api/auth/register', {
      ...body,
      username: 'alice2',
    });
    expect(second.status).toBe(404);

    const expired = await createInvitation(env, {
      kind: 'invite',
      createdBy: admin!.id,
      ttlSec: -10,
    });
    const res = await new Client('198.51.100.62').post('/api/auth/register', {
      ...body,
      token: expired.token,
      username: 'carol',
    });
    expect(res.status).toBe(404);
  });

  it("libère l'invitation si le nom d'utilisateur est déjà pris", async () => {
    await bootstrapAdmin('admin');
    const inv = await createInvitation(env, { kind: 'invite', createdBy: null });
    const dup = await new Client('198.51.100.70').post('/api/auth/register', {
      token: inv.token,
      username: 'admin',
      password: PASSWORD,
      displayName: 'X',
      acceptPrivacy: true,
    });
    expect(dup.status).toBe(409);
    const ok = await new Client('198.51.100.71').post('/api/auth/register', {
      token: inv.token,
      username: 'nouveau',
      password: PASSWORD,
      displayName: 'Nouveau',
      acceptPrivacy: true,
    });
    expect(ok.status).toBe(201);
  });

  it('un lien de réinitialisation change le mot de passe et révoque les sessions', async () => {
    const admin = await bootstrapAdmin('admin');
    const user = await env.DB.prepare('SELECT id FROM users').first<{ id: string }>();
    const inv = await createInvitation(env, {
      kind: 'reset',
      createdBy: user!.id,
      targetUserId: user!.id,
    });
    const res = await new Client('198.51.100.80').post('/api/auth/reset-password', {
      token: inv.token,
      password: 'un-autre-mot-de-passe-1',
    });
    expect(res.status).toBe(200);
    expect((await admin.get('/api/account')).status).toBe(401);
    const login = await new Client('198.51.100.81').post('/api/auth/login', {
      username: 'admin',
      password: 'un-autre-mot-de-passe-1',
    });
    expect(login.status).toBe(200);
  });
});

describe('compte', () => {
  it('change le mot de passe (ancien requis)', async () => {
    const c = await bootstrapAdmin('admin');
    const bad = await c.post('/api/account/password', {
      currentPassword: 'faux-faux-faux',
      newPassword: 'nouveau-mot-de-passe-1',
    });
    expect(bad.status).toBe(401);
    const ok = await c.post('/api/account/password', {
      currentPassword: PASSWORD,
      newPassword: 'nouveau-mot-de-passe-1',
    });
    expect(ok.status).toBe(200);
    const login = await new Client('198.51.100.90').post('/api/auth/login', {
      username: 'admin',
      password: 'nouveau-mot-de-passe-1',
    });
    expect(login.status).toBe(200);
  });

  it('refuse un mot de passe trop court', async () => {
    const c = await bootstrapAdmin('admin');
    const res = await c.post('/api/account/password', {
      currentPassword: PASSWORD,
      newPassword: 'court',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('validation_error');
  });
});
