import type { MiddlewareHandler } from 'hono';
import { APP_NEED_REFRESH_HEADER, APP_REFRESH_TOKEN_HEADER } from '@panel/shared';
import type { AppEnv } from '../types';

// Le jeton est relu au plus toutes les 5 s par isolat : une lecture D1 par requête serait inutile.
const TTL = 5_000;
let cached: { token: string; at: number } | null = null;

export function rememberRefreshToken(token: string): void {
  cached = { token, at: Date.now() };
}

/** Jeton de rechargement en vigueur ('0' tant qu'aucun admin n'a demandé de rechargement). */
export async function readRefreshToken(db: D1Database, fresh = false): Promise<string> {
  if (!fresh && cached && Date.now() - cached.at < TTL) return cached.token;
  const row = await db
    .prepare("SELECT value FROM app_state WHERE key = 'refresh_token'")
    .first<{ value: string }>();
  const token = row?.value ?? '0';
  rememberRefreshToken(token);
  return token;
}

/**
 * Chaque réponse porte le jeton en vigueur ; si le client en connaît un autre, elle lui demande de recharger
 * la page (le build, lui, est comparé par le Worker web : apps/web/worker/index.ts).
 */
export const appRefreshMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  let token: string;
  try {
    token = await readRefreshToken(c.env.DB);
  } catch {
    return;
  }
  c.header(APP_REFRESH_TOKEN_HEADER, token);
  const known = c.req.header(APP_REFRESH_TOKEN_HEADER);
  if (known && known !== token) c.header(APP_NEED_REFRESH_HEADER, '1');
};
