import { createExecutionContext, env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { bootstrapAdmin, ORIGIN, resetDb, type Client } from './helpers';
import { edHandler, installFetchMock, newEdState, type RecordedCall } from './mocks';

let mock: ReturnType<typeof installFetchMock> | undefined;
afterEach(() => mock?.restore());
beforeEach(async () => {
  await resetDb();
});

async function callWithEnv(
  client: Client,
  path: string,
  body: unknown,
  over: Record<string, unknown>,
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
  return { status: res.status, body: (await res.json()) as any };
}

describe('École Directe bloque les IP Cloudflare (HTTP 403)', () => {
  it('renvoie une erreur explicite « blocked » et la journalise', async () => {
    mock = installFetchMock(() => new Response('Forbidden', { status: 403 }));
    const admin = await bootstrapAdmin('admin');
    const res = await admin.post('/api/ecoledirecte/link', { identifiant: 'x', password: 'y' });
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('ecoledirecte_blocked');
    expect(res.body.error.message).toContain('ED_API_BASE');
    const log = await env.DB.prepare(
      "SELECT detail FROM logs WHERE event = 'ed_link_failed'",
    ).first<{
      detail: string;
    }>();
    expect(JSON.parse(log!.detail)).toEqual({ reason: 'blocked', edCode: 403 });
  });
});

describe('relais ED_API_BASE', () => {
  it('route tous les appels École Directe par le relais configuré', async () => {
    const ed = newEdState();
    const inner = edHandler(ed);
    mock = installFetchMock((call) => {
      if (call.url.host !== 'ed-relay.example.com') return undefined; // tout appel direct échoue
      const rewritten: RecordedCall = {
        ...call,
        url: new URL(
          call.url
            .toString()
            .replace('https://ed-relay.example.com/v3', 'https://api.ecoledirecte.com/v3'),
        ),
      };
      return inner(rewritten);
    });
    const admin = await bootstrapAdmin('admin');
    const res = await callWithEnv(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      { ED_API_BASE: 'https://ed-relay.example.com/v3/' },
    );
    expect(res.status).toBe(200);
    expect(mock.calls.length).toBeGreaterThan(1);
    expect(mock.calls.every((c) => c.url.host === 'ed-relay.example.com')).toBe(true);
  });

  it('ignore une valeur non HTTPS (retour à l’API officielle)', async () => {
    const ed = newEdState();
    mock = installFetchMock(edHandler(ed));
    const admin = await bootstrapAdmin('admin');
    const res = await callWithEnv(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      { ED_API_BASE: 'http://evil.example.com' },
    );
    expect(res.status).toBe(200);
    expect(mock.calls.every((c) => c.url.host === 'api.ecoledirecte.com')).toBe(true);
  });
});
