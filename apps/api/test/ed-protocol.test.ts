import { createExecutionContext, env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { bootstrapAdmin, ORIGIN, resetDb, type Client } from './helpers';
import { edHandler, installFetchMock, newEdState } from './mocks';

let mock: ReturnType<typeof installFetchMock> | undefined;
afterEach(() => mock?.restore());
beforeEach(async () => {
  await resetDb();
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
  return { status: res.status, body: (await res.json()) as any };
}

describe('protocole « web » (aligné sur hacf-fr/ecoledirecte_api)', () => {
  it('envoie tous les cookies GTK, des en-têtes de navigateur, la version 4.104.3 et un mot de passe brut', async () => {
    const ed = newEdState();
    mock = installFetchMock(edHandler(ed));
    const admin = await bootstrapAdmin('admin');
    const res = await post(admin, '/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    expect(res.status).toBe(200);

    const login = ed.logins[0]!;
    expect(login.version).toBe('4.104.3');
    expect(login.headers.get('Cookie')).toContain('GTK=gtk-value');
    expect(login.headers.get('Cookie')).toContain('a1b2c3=companion-value'); // le cookie d'accompagnement aussi
    expect(login.headers.get('X-GTK')).toBe('gtk-value');
    expect(login.headers.get('Origin')).toBe('https://www.ecoledirecte.com');
    expect(login.headers.get('Referer')).toBe('https://www.ecoledirecte.com/');
    expect(login.headers.get('User-Agent')).toMatch(/Chrome/);
    // Premier message minimal (sans fa/uuid), mot de passe tel que saisi.
    expect(login.payload).toEqual({
      identifiant: ed.identifiant,
      motdepasse: ed.password,
      isReLogin: false,
    });
  });

  it('QCM : reconnexion avec cn/cv/uuid/fa après une nouvelle étape GTK', async () => {
    const ed = newEdState({ requireMfa: true });
    mock = installFetchMock(edHandler(ed));
    const admin = await bootstrapAdmin('admin');
    const start = await post(admin, '/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    expect(start.body.status).toBe('ecoledirecte_mfa');
    const gtkBefore = mock.calls.filter((c) => c.url.searchParams.get('gtk') === '1').length;
    await post(admin, '/api/ecoledirecte/link/mfa', {
      challengeId: start.body.challengeId,
      choice: 1,
      password: ed.password,
    });
    expect(mock.calls.filter((c) => c.url.searchParams.get('gtk') === '1').length).toBe(
      gtkBefore + 1,
    );
    expect(ed.logins.at(-1)!.payload).toMatchObject({
      cn: 'cn-ok',
      cv: 'cv-ok',
      uuid: '',
      fa: [{ cn: 'cn-ok', cv: 'cv-ok' }],
    });
  });
});

describe('protocole « mobile » (BlocksHub/BlocksDirecte, ED_PROTOCOL=mobile)', () => {
  const over = { ED_PROTOCOL: 'mobile' };

  it('utilise v=8.0.0, le User-Agent EDMOBILE, sans GTK ni Origin', async () => {
    const ed = newEdState({ protocol: 'mobile' });
    mock = installFetchMock(edHandler(ed));
    const admin = await bootstrapAdmin('admin');
    const res = await post(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      over,
    );
    expect(res.status).toBe(200);
    expect(mock.calls.some((c) => c.url.searchParams.get('gtk') === '1')).toBe(false);
    const login = ed.logins[0]!;
    expect(login.version).toBe('8.0.0');
    expect(login.headers.get('User-Agent')).toContain('EDMOBILE v8.0.0');
    expect(login.headers.get('Origin')).toBeNull();
    expect(login.payload.motdepasse).toBe(ed.password);
  });

  it('QCM : jeton 2fa-token en en-tête, puis reconnexion avec cn et cv', async () => {
    const ed = newEdState({ protocol: 'mobile', requireMfa: true });
    mock = installFetchMock(edHandler(ed));
    const admin = await bootstrapAdmin('admin');
    const start = await post(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      over,
    );
    expect(start.body.status).toBe('ecoledirecte_mfa');
    expect(start.body.propositions).toEqual(['Lyon', 'Paris']);
    const bad = await post(
      admin,
      '/api/ecoledirecte/link/mfa',
      { challengeId: start.body.challengeId, choice: 0, password: ed.password },
      over,
    );
    expect(bad.status).toBe(401);
    const start2 = await post(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      over,
    );
    const ok = await post(
      admin,
      '/api/ecoledirecte/link/mfa',
      { challengeId: start2.body.challengeId, choice: 1, password: ed.password },
      over,
    );
    expect(ok.status).toBe(200);
    expect(ed.logins.at(-1)!.payload).toMatchObject({ cn: 'cn-ok', cv: 'cv-ok' });
    expect(ed.logins.at(-1)!.payload.fa).toBeUndefined();
  });

  it('synchronise devoirs et notes avec le protocole mobile', async () => {
    const ed = newEdState({ protocol: 'mobile' });
    mock = installFetchMock(edHandler(ed));
    const admin = await bootstrapAdmin('admin');
    await post(
      admin,
      '/api/ecoledirecte/link',
      { identifiant: ed.identifiant, password: ed.password },
      over,
    );
    const sync = await post(admin, '/api/ecoledirecte/sync', {}, over);
    expect(sync.status).toBe(200);
    expect(sync.body.homework).toBe(2);
    expect(
      mock.calls
        .filter((c) => /cahierdetexte|notes/i.test(c.url.pathname))
        .every((c) => c.url.searchParams.get('v') === '8.0.0'),
    ).toBe(true);
  });
});
