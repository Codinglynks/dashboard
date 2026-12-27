import { randomToken, sha256Hex } from '../lib/crypto';
import { nowSec } from '../lib/http';

/** Le temps que le navigateur s'ouvre. */
const HANDOFF_TTL_SEC = 60;

/** Jeton à usage unique qui ouvre, dans le navigateur, une session du même compte. */
export async function createWebHandoff(db: D1Database, sessionId: string): Promise<string> {
  const token = randomToken(32);
  await db
    .prepare('INSERT INTO web_handoffs (token_hash, session_id, expires_at_ts) VALUES (?, ?, ?)')
    .bind(await sha256Hex(token), sessionId, nowSec() + HANDOFF_TTL_SEC)
    .run();
  return token;
}

/** Consomme le jeton ; null s'il est inconnu, expiré, ou si la session de l'application est terminée. */
export async function consumeWebHandoff(
  db: D1Database,
  token: string,
): Promise<{ userId: string; authenticatedAt: number } | null> {
  const row = await db
    .prepare('DELETE FROM web_handoffs WHERE token_hash = ? RETURNING session_id, expires_at_ts')
    .bind(await sha256Hex(token))
    .first<{ session_id: string; expires_at_ts: number }>();
  const now = nowSec();
  if (!row || row.expires_at_ts <= now) return null;
  const session = await db
    .prepare(
      `SELECT s.user_id, COALESCE(s.reauth_at_ts, s.created_at_ts) AS authenticated_at_ts
         FROM sessions s JOIN users u ON u.id = s.user_id AND u.active = 1
        WHERE s.id = ? AND s.expires_at_ts > ?`,
    )
    .bind(row.session_id, now)
    .first<{ user_id: string; authenticated_at_ts: number }>();
  return session && { userId: session.user_id, authenticatedAt: session.authenticated_at_ts };
}
