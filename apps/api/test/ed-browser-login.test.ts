import { createExecutionContext, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { bootstrapAdmin, Client, ORIGIN, registerUser, resetDb } from './helpers';

const account = (id = 4242) => ({
  id,
  accountType: 'E',
  displayName: 'Camille Dupont',
  students: [{ id, name: 'Camille Dupont' }],
});

async function post(
  client: Client,
  path: string,
  body: unknown,
  over: Record<string, unknown> = {},
) {
  const csrf = client.csrf ?? (await client.refreshCsrf());
  const res = await app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        Cookie: client.cookieHeader(),
        'X-CSRF-Token': csrf,
        'CF-Connecting-IP': client.ip,
      },
      body: JSON.stringify(body),
    }),
    { ...env, ...over } as typeof env,
    createExecutionContext(),
  );
  // Reporte les cookies posés (session) dans le client.
  for (const line of res.headers.getSetCookie()) {
    const [pair = ''] = line.split(';');
    const i = pair.indexOf('=');
    client.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
  return { status: res.status, body: (await res.json()) as any };
}

const TRUST = { ED_TRUST_BROWSER_LOGIN: 'true' };

beforeEach(async () => {
  await resetDb();
});

describe('connexion École Directe « de confiance navigateur »', () => {
  async function setup() {
    const admin = await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.170');
    await bob.post('/api/ecoledirecte/link-browser', { account: account(4242) });
    return { admin, bob };
  }

  it('est désactivée par défaut', async () => {
    await setup();
    const res = await post(new Client('198.51.100.171'), '/api/auth/ecoledirecte/browser-login', {
      account: account(),
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('browser_login_disabled');
    const cfg = await new Client().get('/api/auth/config');
    expect(cfg.body.edBrowserLogin).toBe(false);
  });

  it('connecte le compte rattaché quand elle est activée, et journalise la confiance accordée', async () => {
    await setup();
    const visitor = new Client('198.51.100.172');
    const res = await post(
      visitor,
      '/api/auth/ecoledirecte/browser-login',
      { account: account() },
      TRUST,
    );
    expect(res.status).toBe(200);
    const session = await visitor.get('/api/auth/session');
    expect(session.body.authenticated).toBe(true);
    expect(session.body.user.displayName).toBe('bob');
    const log = await env.DB.prepare(
      "SELECT level, method, detail FROM logs WHERE event = 'login_trusted_browser'",
    ).first<any>();
    expect(log).toMatchObject({ level: 'warn', method: 'ecoledirecte' });
    expect(JSON.parse(log.detail)).toEqual({ trust: 'browser' });
  });

  it('refuse un compte École Directe non rattaché ou un utilisateur désactivé', async () => {
    const { admin } = await setup();
    const stranger = await post(
      new Client('198.51.100.173'),
      '/api/auth/ecoledirecte/browser-login',
      { account: account(999) },
      TRUST,
    );
    expect(stranger.status).toBe(401);
    expect(stranger.body.error.code).toBe('ed_not_linked');
    const users = (await admin.get('/api/admin/users')).body.users;
    const bobId = users.find((u: any) => u.displayName === 'bob').id;
    await admin.post(`/api/admin/users/${bobId}/deactivate`);
    const inactive = await post(
      new Client('198.51.100.174'),
      '/api/auth/ecoledirecte/browser-login',
      { account: account() },
      TRUST,
    );
    expect(inactive.status).toBe(401);
    const logs = JSON.stringify(
      (await env.DB.prepare("SELECT * FROM logs WHERE event = 'login_failed'").all()).results,
    );
    expect(logs).toContain('not_whitelisted');
  });

  it('exclut les administrateurs par défaut ("true"), pas avec "all"', async () => {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link-browser', { account: account(7) });
    const blocked = await post(
      new Client('198.51.100.175'),
      '/api/auth/ecoledirecte/browser-login',
      { account: account(7) },
      TRUST,
    );
    expect(blocked.status).toBe(401);
    expect(blocked.body.error.code).toBe('ed_admin_excluded');
    const visitor = new Client('198.51.100.176');
    const allowed = await post(
      visitor,
      '/api/auth/ecoledirecte/browser-login',
      { account: account(7) },
      { ED_TRUST_BROWSER_LOGIN: 'all' },
    );
    expect(allowed.status).toBe(200);
    expect((await visitor.get('/api/auth/session')).body.user.role).toBe('admin');
  });

  it('applique le rate limiting par IP et par compte annoncé', async () => {
    await setup();
    let last = 0;
    for (let i = 0; i < 9; i++) {
      last = (
        await post(
          new Client(`198.51.100.${180 + i}`),
          '/api/auth/ecoledirecte/browser-login',
          { account: account(555) },
          TRUST,
        )
      ).status;
    }
    expect(last).toBe(429);
  });

  it('exige un CSRF valide et valide strictement le corps', async () => {
    await setup();
    const c = new Client('198.51.100.190');
    expect(
      (
        await c.post(
          '/api/auth/ecoledirecte/browser-login',
          { account: account() },
          { csrf: false },
        )
      ).status,
    ).toBe(403);
    const bad = await post(
      c,
      '/api/auth/ecoledirecte/browser-login',
      { account: { id: 'x' } },
      TRUST,
    );
    expect(bad.status).toBe(400);
  });

  it('un même compte École Directe ne peut pas être rattaché à deux utilisateurs', async () => {
    const { bob } = await setup();
    const alice = await registerUser('alice', '198.51.100.191');
    const res = await alice.post('/api/ecoledirecte/link-browser', { account: account(4242) });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ed_already_linked');
    expect((await bob.get('/api/ecoledirecte/status')).body.linked).toBe(true);
  });
});
