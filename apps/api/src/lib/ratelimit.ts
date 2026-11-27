import { nowSec, tooManyRequests } from './http';

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfter: number;
}

/**
 * Compteur à fenêtre fixe stocké en D1 : incrémente puis compare à la limite.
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
       ON CONFLICT (key, window_start_ts) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(key, windowStart)
    .first<{ count: number }>();
  const count = row?.count ?? 1;
  return { allowed: count <= limit, count, retryAfter: windowStart + windowSec - now };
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
  loginIdentifier: { limit: 8, windowSec: 600 },
  mfa: { limit: 10, windowSec: 600 },
  bootstrap: { limit: 5, windowSec: 900 },
  register: { limit: 10, windowSec: 900 },
  oauthStart: { limit: 30, windowSec: 600 },
} as const;
