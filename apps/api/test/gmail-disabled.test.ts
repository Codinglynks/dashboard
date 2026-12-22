import { createExecutionContext, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { runScheduled } from '../src/cron';
import { CRON_GMAIL } from '../src/services/cron-sync';
import { bootstrapAdmin, ORIGIN, resetDb, type Client } from './helpers';

const noGmail = { ...env, DISABLE_GMAIL: 'true' };

/** Appelle l'application avec `DISABLE_GMAIL=true` (Google configuré, Gmail seul coupé). */
async function withoutGmail(
  client: Client,
  method: string,
  path: string,
  body?: unknown,
  withCsrf = false,
) {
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
    noGmail,
    createExecutionContext(),
  );
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

beforeEach(async () => {
  await resetDb();
});

describe('DISABLE_GMAIL : seul Gmail est désactivé', () => {
  it('le statut indique Gmail désactivé, Google reste actif', async () => {
    const admin = await bootstrapAdmin('admin');
    const status = await withoutGmail(admin, 'GET', '/api/google/status');
    expect(status.body).toMatchObject({
      enabled: true,
      gmailEnabled: false,
      features: { gmail: false, gmail_send: false, gmail_modify: false },
    });
    expect((await admin.get('/api/google/status')).body.gmailEnabled).toBe(true);
  });

  it('Calendar reste connectable, Gmail est refusé', async () => {
    const admin = await bootstrapAdmin('admin');
    const cal = await withoutGmail(
      admin,
      'POST',
      '/api/google/connect',
      { feature: 'calendar' },
      true,
    );
    expect(cal.status).toBe(200);
    for (const feature of ['gmail', 'gmail_send', 'gmail_modify']) {
      const res = await withoutGmail(admin, 'POST', '/api/google/connect', { feature }, true);
      expect(res.status, feature).toBe(409);
      expect(res.body.error.code).toBe('gmail_disabled');
    }
  });

  it('les routes Gmail répondent gmail_disabled', async () => {
    const admin = await bootstrapAdmin('admin');
    for (const [method, path] of [
      ['GET', '/api/gmail/threads'],
      ['GET', '/api/gmail/labels'],
      ['POST', '/api/gmail/sync'],
    ] as const) {
      const res = await withoutGmail(admin, method, path, undefined, method === 'POST');
      expect(res.status, path).toBe(409);
      expect(res.body.error.code).toBe('gmail_disabled');
    }
  });

  it('le tableau de bord et le cron Gmail ignorent Gmail', async () => {
    const admin = await bootstrapAdmin('admin');
    const today = await withoutGmail(admin, 'GET', '/api/dashboard/today');
    expect(today.status).toBe(200);
    expect(today.body.integrations).toMatchObject({ gmail: false });
    await runScheduled({ cron: CRON_GMAIL } as unknown as ScheduledController, noGmail);
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM sync_state').first<{ n: number }>())?.n,
    ).toBe(0);
  });
});
