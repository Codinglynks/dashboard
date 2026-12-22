import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, errorMessage, onReauthRequired, setCsrfToken } from '../src/api';

type Call = { url: string; init: RequestInit };
let calls: Call[];

function mockFetch(handler: (url: string, init: RequestInit) => Response) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return handler(url, init);
    }),
  );
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => setCsrfToken(null));
afterEach(() => vi.unstubAllGlobals());

describe('client API', () => {
  it("n'appelle que des chemins relatifs /api (même origine)", async () => {
    mockFetch((url) =>
      url === '/api/auth/csrf' ? json({ csrfToken: 'tok' }) : json({ ok: true }),
    );
    await api.get('/api/tasks');
    await api.post('/api/tasks', { title: 'x' });
    expect(calls.every((c) => c.url.startsWith('/api/'))).toBe(true);
    expect(
      calls.every((c) => c.init.credentials === 'same-origin' || c.init.credentials === undefined),
    ).toBe(true);
  });

  it('envoie le jeton CSRF sur les mutations uniquement', async () => {
    mockFetch((url) =>
      url === '/api/auth/csrf' ? json({ csrfToken: 'tok-123' }) : json({ ok: true }),
    );
    await api.get('/api/tasks');
    expect(calls).toHaveLength(1);
    expect((calls[0]!.init.headers as Record<string, string>)['X-CSRF-Token']).toBeUndefined();

    await api.post('/api/tasks', { a: 1 });
    const post = calls.at(-1)!;
    expect((post.init.headers as Record<string, string>)['X-CSRF-Token']).toBe('tok-123');
    expect(post.init.body).toBe('{"a":1}');
    // Le jeton est mis en cache : pas de nouvel appel /csrf.
    await api.del('/api/tasks/1');
    expect(calls.filter((c) => c.url === '/api/auth/csrf')).toHaveLength(1);
  });

  it('redemande le mot de passe puis renvoie la requête, ou laisse l’erreur si la fenêtre est fermée', async () => {
    let confirmed = false;
    mockFetch((url) => {
      if (url === '/api/auth/csrf') return json({ csrfToken: 'tok' });
      return confirmed
        ? json({ ok: true })
        : json({ error: { code: 'password_confirmation_required', message: 'Confirmez' } }, 403);
    });
    onReauthRequired(async () => false);
    await expect(api.post('/api/account/totp/setup')).rejects.toMatchObject({
      code: 'password_confirmation_required',
    });
    onReauthRequired(async () => (confirmed = true));
    expect(await api.post('/api/account/totp/setup')).toEqual({ ok: true });
    onReauthRequired(null);
  });

  it('réessaie une fois avec un nouveau jeton si le CSRF est refusé', async () => {
    let tokens = 0;
    mockFetch((url, init) => {
      if (url === '/api/auth/csrf') return json({ csrfToken: `tok-${++tokens}` });
      const sent = (init.headers as Record<string, string>)['X-CSRF-Token'];
      return sent === 'tok-2'
        ? json({ ok: true })
        : json({ error: { code: 'csrf', message: 'Jeton CSRF invalide' } }, 403);
    });
    await expect(api.post('/api/x', {})).resolves.toEqual({ ok: true });
    expect(tokens).toBe(2);
  });

  it('convertit les erreurs HTTP en ApiError lisible', async () => {
    mockFetch((url) =>
      url === '/api/auth/csrf'
        ? json({ csrfToken: 't' })
        : json(
            {
              error: {
                code: 'validation_error',
                message: 'Données invalides',
                issues: [{ path: 'title', message: 'Titre requis' }],
              },
            },
            400,
          ),
    );
    const err = (await api.post('/api/tasks', {}).catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
    expect(err.code).toBe('validation_error');
    expect(errorMessage(err)).toBe('Titre requis');
  });

  it('gère les pannes réseau et les réponses non JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline');
      }),
    );
    setCsrfToken('t');
    const net = (await api.get('/api/x').catch((e: unknown) => e)) as ApiError;
    expect(net.code).toBe('network');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>502</html>', { status: 502 })),
    );
    const bad = (await api.get('/api/x').catch((e: unknown) => e)) as ApiError;
    expect(bad).toBeInstanceOf(ApiError);
    expect(bad.status).toBe(502);
  });
});
