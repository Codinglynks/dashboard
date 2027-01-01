import { beforeEach, describe, expect, it } from 'vitest';
import wranglerToml from '../wrangler.toml?raw';
import { app } from '../src/index';
import { CRON_AI, CRON_CLEANUP, CRON_ED, CRON_GMAIL } from '../src/services/cron-sync';
import { bootstrapAdmin, Client, resetDb } from './helpers';

/** Routes de l'application, hors middlewares globaux. */
function routes() {
  return app.routes
    .filter((r) => r.method !== 'ALL')
    .map((r) => ({ method: r.method, path: r.path.replace(/:[A-Za-z]+/g, 'x') }));
}

const PUBLIC_GET = new Set([
  '/api/health',
  '/api/app/refresh',
  // Mises à jour de l'application Android : lecture seule, vérifiées même déconnecté (docs/android.md).
  '/api/app/android/minimum',
  '/api/app/android/x',
  '/api/app/android/x/x{[0-9]+\\.apk}',
  '/api/auth/config',
  '/api/auth/csrf',
  '/api/auth/session',
  '/api/auth/bootstrap',
  '/api/auth/invitation/x',
  '/api/auth/google/login',
  '/api/auth/google/callback',
]);

const PUBLIC_POST = new Set([
  // Défi à attester avant une connexion depuis l'application Android.
  '/api/auth/app-challenge',
  '/api/auth/bootstrap',
  '/api/auth/login',
  '/api/auth/login/totp',
  '/api/auth/register',
  '/api/auth/reset-password',
  '/api/auth/ecoledirecte/login',
  '/api/auth/ecoledirecte/mfa',
  '/api/auth/ecoledirecte/register',
  '/api/auth/ecoledirecte/register/mfa',
  '/api/auth/logout',
  // Connexion Google par FedCM : anonymes par nature (nonce à usage unique, signature vérifiée).
  '/api/auth/google/fedcm/start',
  '/api/auth/google/fedcm',
  // Site ouvert par l'application Android : jeton à usage unique, valable une minute.
  '/api/auth/web-handoff/open',
]);

beforeEach(async () => {
  await resetDb();
});

describe('revue de sécurité automatique des routes', () => {
  it('a bien énuméré les routes', () => {
    expect(routes().length).toBeGreaterThan(60);
  });

  it('toute mutation exige un jeton CSRF valide (avec ou sans session)', async () => {
    const admin = await bootstrapAdmin('admin');
    const anon = new Client('198.51.100.60');
    const mutating = routes().filter((r) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method));
    expect(mutating.length).toBeGreaterThan(30);
    for (const r of mutating) {
      for (const client of [anon, admin]) {
        const res = await client.req(r.method, r.path, {}, { csrf: false });
        expect(res.status, `${r.method} ${r.path} sans CSRF`).toBe(403);
        expect(res.body.error.code, `${r.method} ${r.path}`).toBe('csrf');
      }
    }
  });

  it('toute route non publique exige une session (401 si anonyme)', async () => {
    const anon = new Client('198.51.100.61');
    for (const r of routes()) {
      if (r.method === 'GET' && PUBLIC_GET.has(r.path)) continue;
      if (r.method === 'POST' && PUBLIC_POST.has(r.path)) continue;
      const csrf = await anon.refreshCsrf();
      const res = await anon.req(r.method, r.path, r.method === 'GET' ? undefined : {}, { csrf });
      expect(res.status, `${r.method} ${r.path} anonyme`).toBe(401);
    }
    // Une requête par route (jusqu'à 20 s, seul) : le délai doit rester large quand la suite tourne en parallèle.
  }, 60_000);

  it('les routes /api/admin sont réservées aux admins (403 pour un utilisateur simple)', async () => {
    const { registerUser } = await import('./helpers');
    await bootstrapAdmin('admin');
    const user = await registerUser('bob', '198.51.100.62');
    const csrf = await user.refreshCsrf();
    for (const r of routes().filter((x) => x.path.startsWith('/api/admin'))) {
      const res = await user.req(r.method, r.path, r.method === 'GET' ? undefined : {}, { csrf });
      expect(res.status, `${r.method} ${r.path}`).toBe(403);
    }
  });

  it("n'expose aucun en-tête permissif et interdit la mise en cache", async () => {
    const res = await new Client().raw('GET', '/api/auth/session');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('__Host-csrf='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
  });
});

describe('configuration de déploiement', () => {
  it('les Cron Triggers de wrangler.toml correspondent aux constantes du code', () => {
    const match = /crons\s*=\s*\[([^\]]*)\]/.exec(wranglerToml);
    expect(match).not.toBeNull();
    const crons = [...match![1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(crons.sort()).toEqual([CRON_AI, CRON_CLEANUP, CRON_ED, CRON_GMAIL].sort());
  });

  it('wrangler.toml ne contient ni secret ni URL de production', () => {
    // Commentaires exclus : seules les valeurs configurées comptent.
    const config = wranglerToml
      .split('\n')
      .filter((l) => !l.trim().startsWith('#') && !l.startsWith('ED_API_BASE')) // URL du proxy tiers
      .join('\n');
    expect(config).not.toMatch(/ENCRYPTION_KEY\s*=|CLIENT_SECRET\s*=|CLIENT_ID\s*=/);
    expect(config).not.toMatch(/https?:\/\//);
    expect(config).toMatch(/workers_dev\s*=\s*false/);
  });
});
