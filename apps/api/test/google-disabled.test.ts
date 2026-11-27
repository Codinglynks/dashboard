import { createExecutionContext, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { runScheduled } from '../src/cron';
import { CRON_GMAIL } from '../src/services/cron-sync';
import { bootstrapAdmin, Client, ORIGIN, PASSWORD, resetDb } from './helpers';

/** Appelle l'application avec un environnement SANS identifiants Google (intégration omise). */
async function withoutGoogle(
  client: Client,
  method: string,
  path: string,
  body?: unknown,
  withCsrf = false,
) {
  const noGoogle = { ...env, GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined };
  const headers: Record<string, string> = { 'CF-Connecting-IP': client.ip, Origin: ORIGIN };
  const cookie = client.cookieHeader();
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (withCsrf) headers['X-CSRF-Token'] = client.csrf ?? (await client.refreshCsrf());
  const res = await app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    }),
    noGoogle,
    createExecutionContext(),
  );
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

beforeEach(async () => {
  await resetDb();
});

describe('intégration Google omise (GOOGLE_CLIENT_ID / SECRET absents) : ignorée', () => {
  it('la configuration publique indique que Google est désactivé', async () => {
    const c = new Client();
    expect((await withoutGoogle(c, 'GET', '/api/auth/config')).body).toMatchObject({
      googleEnabled: false,
    });
    expect((await c.get('/api/auth/config')).body).toMatchObject({ googleEnabled: true });
  });

  it('la connexion Google redirige vers le login sans erreur serveur', async () => {
    const c = new Client();
    const start = await withoutGoogle(c, 'GET', '/api/auth/google/login');
    expect(start.status).toBe(302);
    expect(start.headers.get('Location')).toBe('/login?error=google_disabled');
    const cb = await withoutGoogle(c, 'GET', '/api/auth/google/callback?code=x&state=y');
    expect(cb.headers.get('Location')).toBe('/login?error=google_disabled');
  });

  it('le statut, la connexion et les fonctionnalités Calendar/Gmail sont ignorés proprement', async () => {
    const admin = await bootstrapAdmin('admin');
    const status = await withoutGoogle(admin, 'GET', '/api/google/status');
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({ enabled: false, linked: false });

    const connect = await withoutGoogle(
      admin,
      'POST',
      '/api/google/connect',
      { feature: 'calendar' },
      true,
    );
    expect(connect.status).toBe(409);
    expect(connect.body.error.code).toBe('google_disabled');

    for (const path of ['/api/calendar/events', '/api/gmail/messages']) {
      const res = await withoutGoogle(admin, 'GET', path);
      expect(res.status, path).toBe(409);
      expect(res.body.error.code).toBe('google_not_connected');
    }
  });

  it("le reste de l'application (tableau de bord, tâches, mot de passe) fonctionne sans Google", async () => {
    const admin = await bootstrapAdmin('admin');
    const today = await withoutGoogle(admin, 'GET', '/api/dashboard/today');
    expect(today.status).toBe(200);
    expect(today.body.integrations).toMatchObject({ calendar: false, gmail: false });
    const task = await withoutGoogle(admin, 'POST', '/api/tasks', { title: 'Sans Google' }, true);
    expect(task.status).toBe(201);
    const login = await new Client('198.51.100.88').post('/api/auth/login', {
      username: 'admin',
      password: PASSWORD,
    });
    expect(login.status).toBe(200);
  });

  it('le cron Gmail ne fait rien et ne plante pas', async () => {
    await bootstrapAdmin('admin');
    const noGoogle = { ...env, GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined };
    await runScheduled({ cron: CRON_GMAIL } as unknown as ScheduledController, noGoogle);
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM sync_state').first<{ n: number }>())?.n,
    ).toBe(0);
    expect(
      (
        await env.DB.prepare("SELECT COUNT(*) AS n FROM logs WHERE level = 'error'").first<{
          n: number;
        }>()
      )?.n,
    ).toBe(0);
  });
});
