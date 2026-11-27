import type { Context } from 'hono';
import type { AppEnv } from '../types';

/** Origine publique : APP_URL si défini, sinon origine de la requête (URLs de prévisualisation). */
export function appOrigin(c: Context<AppEnv>): string {
  if (c.env.APP_URL) {
    try {
      return new URL(c.env.APP_URL).origin;
    } catch {
      /* APP_URL invalide : repli sur la requête */
    }
  }
  return new URL(c.req.url).origin;
}
