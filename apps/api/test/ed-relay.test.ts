import { createExecutionContext, env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { bootstrapAdmin, Client, ORIGIN, resetDb } from './helpers';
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

describe('Corsfix côté serveur (ED_PROXY=corsfix + clé API)', () => {
  const KEY = 'cfx_test_key_0123456789abcdef';
  const over = { ED_PROXY: 'corsfix', CORSFIX_API_KEY: KEY };

  /** Faux Corsfix : exige la clé API, lit l'URL cible dans `?url=` et relaie vers le faux École Directe. */
  function corsfixMock(ed: ReturnType<typeof newEdState>, key = KEY) {
    const inner = edHandler(ed);
    return installFetchMock((call) => {
      if (call.url.host !== 'proxy.corsfix.com') return undefined; // appel direct = échec
      if (call.headers.get('x-corsfix-key') !== key) {
        return new Response('{"corsfix_error":"invalid_api_key"}', {
          status: 403,
          headers: { 'x-corsfix-status': 'invalid_api_key' },
        });
      }
      return inner({ ...call, url: new URL(call.url.searchParams.get('url')!) });
    });
  }

  it('route les appels par Corsfix (format ?url=) avec x-corsfix-key, sans Origin ni fuite de la clé', async () => {
    const ed = newEdState();
    mock = corsfixMock(ed);
    const admin = await bootstrapAdmin('admin');
    const res = await callWithEnv(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      over,
    );
    expect(res.status).toBe(200);
    expect(mock.calls.length).toBeGreaterThan(1);
    expect(mock.calls.every((c) => c.url.origin === 'https://proxy.corsfix.com')).toBe(true);
    expect(mock.calls.every((c) => c.headers.get('x-corsfix-key') === KEY)).toBe(true);
    expect(mock.calls.every((c) => c.headers.get('Origin') === null)).toBe(true);
    expect(mock.calls[0]!.url.searchParams.get('url')).toMatch(
      /^https:\/\/api\.ecoledirecte\.com\/v3\//,
    );
    const logs = JSON.stringify((await env.DB.prepare('SELECT * FROM logs').all()).results);
    expect(logs).not.toContain(KEY);
  });

  it('permet de se connecter avec École Directe (vérifié par le serveur) via Corsfix', async () => {
    const ed = newEdState({ requireMfa: true });
    mock = corsfixMock(ed);
    const admin = await bootstrapAdmin('admin');
    const start = await callWithEnv(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      over,
    );
    await callWithEnv(
      admin,
      '/api/ecoledirecte/link/mfa',
      { challengeId: start.body.challengeId, choice: 1, password: ed.password },
      over,
    );

    const visitor = new Client('198.51.100.99');
    const login = await callWithEnv(
      visitor,
      '/api/auth/ecoledirecte/login',
      { identifiant: ed.identifiant, password: ed.password },
      over,
    );
    expect(login.body.status).toBe('ecoledirecte_mfa');
    const done = await callWithEnv(
      visitor,
      '/api/auth/ecoledirecte/mfa',
      { challengeId: login.body.challengeId, choice: 1, password: ed.password },
      over,
    );
    expect(done.status).toBe(200);
  });

  it('expose la configuration publique (sans jamais renvoyer la clé)', async () => {
    const get = async (e: Record<string, unknown>) => {
      const r = await app.fetch(
        new Request(`${ORIGIN}/api/auth/config`),
        { ...env, ...e } as typeof env,
        createExecutionContext(),
      );
      return { text: await r.text() };
    };
    const withKey = await get(over);
    expect(JSON.parse(withKey.text)).toMatchObject({ edServerEnabled: true, edProxy: 'corsfix' });
    expect(withKey.text).not.toContain(KEY);
    // Sans clé : le navigateur utilise le SDK gratuit, mais le serveur ne peut pas joindre École Directe.
    const noKey = JSON.parse((await get({ ED_PROXY: 'corsfix' })).text);
    expect(noKey).toMatchObject({ edServerEnabled: false, edProxy: 'corsfix' });
  });

  it("n'envoie jamais la clé à un relais qui n'est pas Corsfix", async () => {
    const ed = newEdState();
    const inner = edHandler(ed);
    mock = installFetchMock((call) =>
      call.url.host === 'relais.exemple.fr'
        ? inner({
            ...call,
            url: new URL(
              call.url
                .toString()
                .replace('https://relais.exemple.fr', 'https://api.ecoledirecte.com'),
            ),
          })
        : undefined,
    );
    const admin = await bootstrapAdmin('admin');
    await callWithEnv(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      { ED_API_BASE: 'https://relais.exemple.fr/v3', ED_PROXY: 'corsfix', CORSFIX_API_KEY: KEY },
    );
    expect(mock.calls.length).toBeGreaterThan(0);
    expect(mock.calls.every((c) => c.headers.get('x-corsfix-key') === null)).toBe(true);
  });

  it.each([
    ['no_active_plan', 'aucun plan actif'],
    ['invalid_api_key', 'clé API invalide'],
    ['invalid_origin', 'domaine non autorisé'],
  ])('explique le refus Corsfix « %s »', async (status, fragment) => {
    mock = installFetchMock(
      () =>
        new Response(`{"corsfix_error":"${status}"}`, {
          status: 403,
          headers: { 'x-corsfix-status': status },
        }),
    );
    const admin = await bootstrapAdmin('admin');
    const res = await callWithEnv(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: 'x', password: 'y' },
      over,
    );
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('ecoledirecte_proxy');
    expect(res.body.error.message).toContain(fragment);
  });
});
