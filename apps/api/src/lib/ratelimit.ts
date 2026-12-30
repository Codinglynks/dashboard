import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { clientNetwork, nowSec, tooManyRequests } from './http';
import { logEvent } from './logger';

export interface RateLimitResult {
  allowed: boolean;
  /** Première tentative refusée de la fenêtre : la seule à journaliser. */
  firstRefusal: boolean;
  retryAfter: number;
}

/**
 * Compteur à fenêtre fixe stocké en D1 : incrémente puis compare à la limite. Il s'arrête juste au-dessus : une
 * tentative déjà bloquée n'écrit plus rien.
 * `key` doit déjà contenir le périmètre (ex. `login:ip:1.2.3.4`).
 */
export async function hitRateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowSec: number,
): Promise<RateLimitResult> {
  const now = nowSec();
  const windowStart = now - (now % windowSec);
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start_ts, count) VALUES (?, ?, 1)
       ON CONFLICT (key, window_start_ts) DO UPDATE SET count = count + 1 WHERE count <= ?
       RETURNING count`,
    )
    .bind(key, windowStart, limit)
    .first<{ count: number }>();
  return {
    allowed: row !== null && row.count <= limit,
    firstRefusal: row !== null && row.count === limit + 1,
    retryAfter: windowStart + windowSec - now,
  };
}

/** Lève une 429 si la limite est dépassée. */
export async function enforceRateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowSec: number,
): Promise<void> {
  const res = await hitRateLimit(db, key, limit, windowSec);
  if (!res.allowed) throw tooManyRequests(res.retryAfter);
}

export async function resetRateLimit(db: D1Database, key: string): Promise<void> {
  await db.prepare('DELETE FROM rate_limits WHERE key = ?').bind(key).run();
}

/** Politiques communes (limite, fenêtre en secondes). */
export const POLICIES = {
  loginIp: { limit: 30, windowSec: 600 },
  /** Par identifiant et par réseau : se tromper ailleurs ne bloque pas la personne chez elle. */
  loginIdentifier: { limit: 8, windowSec: 600 },
  /** Par identifiant, tous réseaux confondus : essais répartis sur beaucoup d'adresses. */
  loginAccount: { limit: 100, windowSec: 600 },
  mfa: { limit: 10, windowSec: 600 },
  /** Ouvertures du panel Admin avec un appareil de confiance : une signature ne se devine pas. */
  adminDevice: { limit: 60, windowSec: 600 },
  bootstrap: { limit: 5, windowSec: 900 },
  register: { limit: 10, windowSec: 900 },
  oauthStart: { limit: 30, windowSec: 600 },
  /** Téléchargements de l'application Android. */
  androidApk: { limit: 30, windowSec: 600 },
} as const;

const identifierKeys = (c: Context<AppEnv>, scope: string, identifier: string) => [
  `${scope}:id:${identifier}:${clientNetwork(c)}`,
  `${scope}:id:${identifier}`,
];

/**
 * Limites d'une connexion par identifiant, dans l'ordre : réseau, identifiant depuis ce réseau, identifiant. La
 * première dépassée arrête tout : un réseau déjà bloqué ne fait pas monter le compteur d'un compte.
 */
export async function enforceLoginLimits(
  c: Context<AppEnv>,
  scope: 'login' | 'login:ed',
  identifier: string,
): Promise<void> {
  const [here, everywhere] = identifierKeys(c, scope, identifier) as [string, string];
  const limits = [
    [`${scope}:ip:${clientNetwork(c)}`, POLICIES.loginIp],
    [here, POLICIES.loginIdentifier],
    [everywhere, POLICIES.loginAccount],
  ] as const;
  for (const [key, policy] of limits) {
    const res = await hitRateLimit(c.env.DB, key, policy.limit, policy.windowSec);
    if (res.allowed) continue;
    if (res.firstRefusal) {
      logEvent(c, {
        level: 'warn',
        category: 'auth',
        event: 'login_failed',
        method: scope === 'login' ? 'password' : 'ecoledirecte',
        userId: null,
        detail: { reason: 'rate_limited' },
      });
    }
    throw tooManyRequests(res.retryAfter);
  }
}

/** Connexion réussie : les essais ratés de cet identifiant sont oubliés. */
export async function resetLoginLimits(
  c: Context<AppEnv>,
  scope: 'login' | 'login:ed',
  identifier: string,
): Promise<void> {
  for (const key of identifierKeys(c, scope, identifier)) await resetRateLimit(c.env.DB, key);
}
