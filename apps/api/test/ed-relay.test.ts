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
    expect(JSON.parse(log!.detail)).toEqual({ reason: 'blocked', edCode: 403, protocol: 'web' });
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

describe('relais VPS (ED_API_BASE + ED_RELAY_KEY)', () => {
  const KEY = 'cle-relais-de-test-0123456789';
  const BASE = 'https://relais.exemple.fr/v3';
  const over = { ED_API_BASE: BASE, ED_RELAY_KEY: KEY };

  /** Faux relais : exige la clé, puis relaie vers le faux École Directe (jamais la clé en amont). */
  function relayMock(ed: ReturnType<typeof newEdState>, key = KEY) {
    const inner = edHandler(ed);
    return installFetchMock((call) => {
      if (call.url.host !== 'relais.exemple.fr') return undefined; // appel direct = échec
      if (call.headers.get('x-relay-key') !== key)
        return new Response('{"error":"unauthorized"}', { status: 401 });
      return inner({
        ...call,
        url: new URL(
          call.url.toString().replace('https://relais.exemple.fr', 'https://api.ecoledirecte.com'),
        ),
      });
    });
  }

  it('route tous les appels par le relais avec la clé, sans jamais la journaliser', async () => {
    const ed = newEdState();
    mock = relayMock(ed);
    const admin = await bootstrapAdmin('admin');
    const res = await callWithEnv(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      over,
    );
    expect(res.status).toBe(200);
    expect(mock.calls.length).toBeGreaterThan(1);
    expect(mock.calls.every((c) => c.url.host === 'relais.exemple.fr')).toBe(true);
    expect(mock.calls.every((c) => c.headers.get('x-relay-key') === KEY)).toBe(true);
    const logs = JSON.stringify((await env.DB.prepare('SELECT * FROM logs').all()).results);
    expect(logs).not.toContain(KEY);
  });

  it('permet de se connecter avec École Directe (vérifié par le serveur) via le relais', async () => {
    const ed = newEdState({ requireMfa: true });
    mock = relayMock(ed);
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
    expect((await visitor.get('/api/auth/session')).body).toBeDefined();
  });

  it('expose la configuration publique : École Directe actif seulement avec un relais', async () => {
    const cfg = async (e: Record<string, unknown>) =>
      (await (
        await app.fetch(
          new Request(`${ORIGIN}/api/auth/config`),
          { ...env, ...e } as typeof env,
          createExecutionContext(),
        )
      ).json()) as any;
    expect(await cfg(over)).toMatchObject({ edServerEnabled: true });
    expect(JSON.stringify(await cfg(over))).not.toContain(KEY);
    expect(await cfg({ ED_API_BASE: '' })).toMatchObject({ edServerEnabled: false });
  });

  it("n'envoie la clé qu'au relais (jamais en direct) et ignore un relais non HTTPS", async () => {
    const ed = newEdState();
    mock = installFetchMock(edHandler(ed)); // appels directs uniquement
    const admin = await bootstrapAdmin('admin');
    await callWithEnv(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      { ED_API_BASE: 'http://relais.exemple.fr/v3', ED_RELAY_KEY: KEY },
    );
    expect(mock.calls.length).toBeGreaterThan(0);
    expect(mock.calls.every((c) => c.url.host === 'api.ecoledirecte.com')).toBe(true);
    expect(mock.calls.every((c) => c.headers.get('x-relay-key') === null)).toBe(true);
  });

  it('accepte ED_API_BASE sans schéma (https:// ajouté) et avec / final, refuse http://', async () => {
    const ed = newEdState();
    mock = relayMock(ed);
    const admin = await bootstrapAdmin('admin');
    const res = await callWithEnv(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      { ED_API_BASE: 'relais.exemple.fr/v3/', ED_RELAY_KEY: KEY },
    );
    expect(res.status).toBe(200);
    expect(
      mock.calls.every((c) => c.url.protocol === 'https:' && c.url.host === 'relais.exemple.fr'),
    ).toBe(true);
    const cfg = async (v: string) =>
      (await (
        await app.fetch(
          new Request(`${ORIGIN}/api/auth/config`),
          { ...env, ED_API_BASE: v } as typeof env,
          createExecutionContext(),
        )
      ).json()) as any;
    expect((await cfg('relais.exemple.fr/v3')).edServerEnabled).toBe(true);
    expect((await cfg('http://relais.exemple.fr/v3')).edServerEnabled).toBe(false);
  });

  it('signale clairement un relais qui refuse la clé (401) comme une erreur École Directe', async () => {
    const ed = newEdState();
    mock = relayMock(ed, 'une-autre-cle');
    const admin = await bootstrapAdmin('admin');
    const res = await callWithEnv(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      over,
    );
    expect(res.status).toBe(502);
    const log = await env.DB.prepare(
      "SELECT detail FROM logs WHERE event = 'ed_link_failed'",
    ).first<{ detail: string }>();
    expect(JSON.parse(log!.detail).edCode).toBe(401);
  });
});
