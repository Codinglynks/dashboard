import { AsyncLocalStorage } from 'node:async_hooks';
import { nowSec, tooManyRequests } from './http';
import { writeLog } from './logger';
import { hitRateLimit } from './ratelimit';

/**
 * Limites des appels sortants vers École Directe. Tout Panel y passe par une seule adresse IP : trop d'appels la
 * feraient bloquer pour tout le monde. Chaque appel réel compte (connexion, question de sécurité, lecture,
 * téléchargement, cron), contrairement aux lectures servies par le cache.
 */
export const ED_LIMITS = {
  user: [
    { limit: 30, windowSec: 60 },
    { limit: 150, windowSec: 600 },
  ],
  /** Un établissement entier peut partager une adresse : plus large que pour une personne. */
  network: [
    { limit: 60, windowSec: 60 },
    { limit: 300, windowSec: 600 },
  ],
  /** Sous la limite du relais (RATE_LIMIT_PER_MINUTE, 120 par défaut), qui répond par une panne. */
  panel: [
    { limit: 100, windowSec: 60 },
    { limit: 600, windowSec: 600 },
  ],
} as const;

/** Pour qui École Directe est appelé. Sans `userId` : connexion. Sans `network` : cron. */
export interface EdCaller {
  db: D1Database;
  userId?: string;
  network?: string;
}

const callers = new AsyncLocalStorage<EdCaller>();

/** Compte les appels École Directe faits par `run`, même terminés en fond, au nom de `caller`. */
export function asEdCaller<T>(caller: EdCaller, run: () => T): T {
  return callers.run(caller, run);
}

/**
 * À appeler avant chaque requête vers École Directe : lève une 429 si une limite est atteinte. Les compteurs montent
 * tous ou aucun, en une requête SQL : un appel refusé ne consomme pas la part des autres.
 */
export async function enforceEdLimits(): Promise<void> {
  const caller = callers.getStore();
  if (!caller) throw new Error('Appel École Directe sans asEdCaller');
  const { db, userId, network } = caller;
  const now = nowSec();
  const ids = { user: userId, network, panel: 'all' };
  const windows = (Object.keys(ED_LIMITS) as (keyof typeof ED_LIMITS)[]).flatMap((scope) =>
    ids[scope] === undefined
      ? []
      : ED_LIMITS[scope].map(({ limit, windowSec }) => ({
          scope,
          key: `ed-out:${scope}:${ids[scope]}:${windowSec}`,
          start: now - (now % windowSec),
          limit,
          windowSec,
        })),
  );
  const json = JSON.stringify(windows);
  const full = `SELECT r.key FROM json_each(?1) w JOIN rate_limits r
      ON r.key = w.value ->> 'key' AND r.window_start_ts = w.value ->> 'start'
    WHERE r.count >= w.value ->> 'limit'`;
  const counted = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start_ts, count)
       SELECT value ->> 'key', value ->> 'start', 1 FROM json_each(?1) WHERE NOT EXISTS (${full})
       ON CONFLICT (key, window_start_ts) DO UPDATE SET count = count + 1
       RETURNING key`,
    )
    .bind(json)
    .all();
  if (counted.results.length > 0) return;

  const reached = new Set(
    (await db.prepare(full).bind(json).all<{ key: string }>()).results.map((r) => r.key),
  );
  let retryAfter = 1;
  for (const { scope, key, start, limit, windowSec } of windows) {
    if (!reached.has(key)) continue;
    retryAfter = Math.max(retryAfter, start + windowSec - now);
    // Journalisé une fois par fenêtre.
    if (!(await hitRateLimit(db, `${key}:log`, 1, windowSec)).allowed) continue;
    await writeLog(db, {
      level: 'warn',
      category: 'sync',
      event: 'ed_rate_limited',
      userId,
      method: 'ecoledirecte',
      detail: { scope, limit, windowSec },
    });
  }
  throw tooManyRequests(retryAfter);
}
