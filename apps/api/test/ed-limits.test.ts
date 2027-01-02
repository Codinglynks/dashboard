import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PRIVACY_CLIENT_HEADER } from '@panel/shared';
import { runScheduled } from '../src/cron';
import { asEdCaller, ED_LIMITS, enforceEdLimits } from '../src/lib/ed-limits';
import { HttpError } from '../src/lib/http';
import { CRON_ED } from '../src/services/cron-sync';
import { bootstrapAdmin, Client, ORIGIN, registerUser, resetDb, userIdOf } from './helpers';
import { edHandler, installFetchMock, newEdState, type EdMockState } from './mocks';
import { app } from '../src/index';

/** Limites des appels vers École Directe (lib/ed-limits.ts) et limites générales de l'API. */

let ed: EdMockState;
let mock: ReturnType<typeof installFetchMock>;
beforeEach(async () => {
  await resetDb();
  ed = newEdState();
  mock = installFetchMock(edHandler(ed));
});
afterEach(() => mock.restore());

async function linked(extra: Record<string, unknown> = {}): Promise<Client> {
  const admin = await bootstrapAdmin('admin');
  const res = await admin.post('/api/ecoledirecte/link', {
    identifiant: ed.identifiant,
    password: ed.password,
    ...extra,
  });
  expect(res.status).toBe(200);
  return admin;
}

/** Remplit un compteur, sur la fenêtre en cours et la suivante (le test peut tomber à cheval). */
async function fill(scope: keyof typeof ED_LIMITS, id: string) {
  const { limit, windowSec } = ED_LIMITS[scope][0];
  const start = Math.floor(Date.now() / 1000 / windowSec) * windowSec;
  for (const at of [start, start + windowSec]) {
    await env.DB.prepare('INSERT OR REPLACE INTO rate_limits VALUES (?, ?, ?)')
      .bind(`ed-out:${scope}:${id}:${windowSec}`, at, limit)
      .run();
  }
}

const counts = async () =>
  Object.fromEntries(
    (
      await env.DB.prepare(
        "SELECT key, SUM(count) AS n FROM rate_limits WHERE key LIKE 'ed-out:%' GROUP BY key",
      ).all<{ key: string; n: number }>()
    ).results.map((r) => [r.key, r.n]),
  );

const limitLogs = async () =>
  (
    await env.DB.prepare("SELECT detail FROM logs WHERE event = 'ed_rate_limited'").all<{
      detail: string;
    }>()
  ).results.map((r) => JSON.parse(r.detail).scope);

describe('limites des appels à École Directe', () => {
  it('compte chaque appel réel par compte, réseau et panel, mais pas les lectures en cache', async () => {
    const admin = await linked();
    const id = await userIdOf('admin');
    await admin.get('/api/ecoledirecte/homework');
    await admin.get('/api/ecoledirecte/homework');
    const calls = mock.calls.length;
    expect(calls).toBe(3); // GTK, connexion, cahier de textes
    expect(await counts()).toEqual({
      [`ed-out:user:${id}:60`]: calls,
      [`ed-out:user:${id}:600`]: calls,
      [`ed-out:network:${admin.ip}:60`]: calls,
      [`ed-out:network:${admin.ip}:600`]: calls,
      'ed-out:panel:all:60': calls,
      'ed-out:panel:all:600': calls,
    });
  });

  it.each(['user', 'network', 'panel'] as const)(
    'limite « %s » : 429 sans appeler École Directe, journalisée une fois',
    async (scope) => {
      const admin = await linked();
      const id = { user: await userIdOf('admin'), network: admin.ip, panel: 'all' }[scope];
      await fill(scope, id);
      const before = await counts();
      const calls = mock.calls.length;
      for (let i = 0; i < 2; i++) {
        const res = await admin.get('/api/ecoledirecte/notes');
        expect(res.status).toBe(429);
        expect(res.body.error.code).toBe('rate_limited');
        expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
      }
      expect(mock.calls.length).toBe(calls);
      // Un appel refusé ne consomme la part de personne.
      const { [`ed-out:${scope}:${id}:60:log`]: _, ...after } = await counts();
      expect(after).toEqual(before);
      expect(await limitLogs()).toEqual([scope]);
    },
  );

  it('ne dépasse jamais la limite avec des appels simultanés', async () => {
    const { limit } = ED_LIMITS.user[0];
    const start = Math.floor(Date.now() / 60_000);
    const results = await asEdCaller({ db: env.DB, userId: 'u', network: 'n' }, () =>
      Promise.allSettled(Array.from({ length: limit + 10 }, () => enforceEdLimits())),
    );
    if (Math.floor(Date.now() / 60_000) !== start) return; // changement de fenêtre
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(limit);
  });

  it('un compte bloqué ne bloque pas les autres', async () => {
    await linked();
    await fill('user', 'quelqu-un-d-autre');
    await asEdCaller({ db: env.DB, userId: 'libre' }, () => enforceEdLimits());
    await expect(
      asEdCaller({ db: env.DB, userId: 'quelqu-un-d-autre' }, () => enforceEdLimits()),
    ).rejects.toBeInstanceOf(HttpError);
  });

  it('refuse un appel fait au nom de personne', async () => {
    await expect(enforceEdLimits()).rejects.toThrow('asEdCaller');
  });

  it('sert la copie en cache quand la limite est atteinte', async () => {
    const admin = await linked();
    const before = await admin.get('/api/ecoledirecte/homework');
    await env.DB.prepare('UPDATE ed_cache SET fetched_at = fetched_at - 3600000').run();
    await fill('panel', 'all');
    const res = await admin.get('/api/ecoledirecte/homework');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(before.body);
  });

  it('limite aussi la connexion, avant toute session', async () => {
    const visitor = new Client('198.51.100.77');
    await fill('network', visitor.ip);
    const res = await visitor.post('/api/auth/ecoledirecte/login', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    expect(res.status).toBe(429);
    expect(mock.calls).toHaveLength(0);
  });

  it('limite atteinte pendant une reconnexion automatique : le compte n’est pas déconnecté', async () => {
    const admin = await linked({ rememberPassword: true });
    const id = await userIdOf('admin');
    ed.tokenValid = false;
    // Une seule place : la lecture passe (jeton expiré), pas la reconnexion.
    const { limit } = ED_LIMITS.user[0];
    await fill('user', id);
    await env.DB.prepare('UPDATE rate_limits SET count = ? WHERE key = ?')
      .bind(limit - 1, `ed-out:user:${id}:60`)
      .run();
    expect((await admin.get('/api/ecoledirecte/timeline')).status).toBe(429);
    const status = await admin.get('/api/ecoledirecte/status');
    expect(status.body).toMatchObject({ needsReauth: false, passwordSaved: true });
  });

  it('cron : limité par compte et pour le panel, sans erreur ni perte de tour', async () => {
    const admin = await linked();
    await admin.put('/api/ecoledirecte/student', { studentId: ed.accountId });
    await fill('panel', 'all');
    const calls = mock.calls.length;
    await runScheduled({ cron: CRON_ED } as unknown as ScheduledController, env);
    expect(mock.calls.length).toBe(calls);
    const crash = await env.DB.prepare(
      "SELECT 1 FROM logs WHERE event IN ('ed_sync_crash', 'cron_failed')",
    ).first();
    expect(crash).toBeNull();
    expect(await env.DB.prepare('SELECT 1 FROM sync_state').first()).toBeNull();
    expect(await limitLogs()).toEqual(['panel']);
  });
});

describe('limites générales de l’API', () => {
  const limiter = (blocked: string) => {
    const keys: string[] = [];
    return {
      keys,
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: key !== blocked };
      },
    };
  };
  const get = (client: Client, over: Partial<typeof env>) =>
    app.fetch(
      new Request(`${ORIGIN}/api/tasks`, {
        headers: {
          Cookie: client.cookieHeader(),
          'CF-Connecting-IP': client.ip,
          [PRIVACY_CLIENT_HEADER]: '1',
        },
      }),
      { ...env, ...over },
    );

  it('par réseau, puis par compte', async () => {
    const client = await registerUser('alice');
    const id = await userIdOf('alice');
    const network = limiter('');
    const user = limiter('');
    await get(client, { NETWORK_LIMITER: network, USER_LIMITER: user });
    expect(network.keys).toEqual([client.ip]);
    expect(user.keys).toEqual([id]);

    const byNetwork = await get(client, { NETWORK_LIMITER: limiter(client.ip) });
    expect(byNetwork.status).toBe(429);
    expect(byNetwork.headers.get('Retry-After')).toBe('60');
    expect((await get(client, { USER_LIMITER: limiter(id) })).status).toBe(429);
  });
});
