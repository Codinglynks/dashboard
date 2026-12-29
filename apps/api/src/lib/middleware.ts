import type { MiddlewareHandler } from 'hono';
import type { AppEnv, AuthContext } from '../types';
import { readCookie } from './cookies';
import { randomToken, timingSafeEqual } from './crypto';
import { forbidden, getIp, unauthorized } from './http';
import { resolveSession, SESSION_TTL_SEC } from './sessions';
import { writeCookie } from './cookies';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** IP + en-têtes de sécurité communs, et chargement de la session si un cookie est présent. */
export const baseMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('ip', getIp(c));
  if (readCookie(c, 'session')) {
    const auth = await resolveSession(c);
    if (auth) c.set('auth', auth);
  }
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'same-origin');
};

function allowedOrigins(c: Parameters<MiddlewareHandler<AppEnv>>[0]): Set<string> {
  const set = new Set<string>([new URL(c.req.url).origin]);
  const add = (v: string | undefined) => {
    if (!v) return;
    try {
      set.add(new URL(v.trim()).origin);
    } catch {
      /* valeur invalide ignorée */
    }
  };
  add(c.env.APP_URL);
  for (const o of (c.env.ALLOWED_ORIGINS ?? '').split(',')) add(o);
  return set;
}

/**
 * Protection CSRF de toutes les mutations (POST/PUT/PATCH/DELETE) :
 *  1. si l'en-tête Origin est présent, il doit appartenir aux origines autorisées ;
 *  2. double-submit : l'en-tête X-CSRF-Token doit égaler le cookie `csrf` (HttpOnly) ;
 *  3. avec une session, il doit aussi égaler le jeton CSRF lié à la session.
 */
export const csrfProtection: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (SAFE_METHODS.has(c.req.method)) return next();

  const origin = c.req.header('Origin');
  if (origin) {
    if (!allowedOrigins(c).has(origin)) throw forbidden('Origine non autorisée', 'bad_origin');
  } else {
    const site = c.req.header('Sec-Fetch-Site');
    if (site && site !== 'same-origin' && site !== 'none') {
      throw forbidden('Requête inter-sites refusée', 'bad_origin');
    }
  }

  const header = c.req.header('X-CSRF-Token');
  const cookie = readCookie(c, 'csrf');
  if (!header || !cookie || !timingSafeEqual(header, cookie)) {
    throw forbidden('Jeton CSRF invalide', 'csrf');
  }
  const auth = c.get('auth');
  if (auth && !timingSafeEqual(header, auth.csrfToken)) {
    throw forbidden('Jeton CSRF invalide', 'csrf');
  }
  return next();
};

/**
 * Renvoie le jeton CSRF courant (session ou cookie anonyme), en le créant si besoin. Le cookie est reposé s'il est absent
 * ou différent de celui de la session : sinon toutes les mutations seraient refusées jusqu'à la prochaine connexion.
 */
export function ensureCsrfToken(c: Parameters<MiddlewareHandler<AppEnv>>[0]): string {
  const auth = c.get('auth');
  const existing = readCookie(c, 'csrf');
  if (auth) {
    if (existing !== auth.csrfToken) writeCookie(c, 'csrf', auth.csrfToken, SESSION_TTL_SEC);
    return auth.csrfToken;
  }
  if (existing && /^[A-Za-z0-9_-]{20,80}$/.test(existing)) return existing;
  const token = randomToken(24);
  writeCookie(c, 'csrf', token, 24 * 3600);
  return token;
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('auth')) throw unauthorized();
  return next();
};

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const auth = c.get('auth');
  if (!auth) throw unauthorized();
  if (auth.role !== 'admin') throw forbidden('Réservé aux administrateurs');
  return next();
};

/** Panel Admin : un code TOTP valide l'a déverrouillé pour cette session. */
export function assertAdminUnlocked(c: Parameters<MiddlewareHandler<AppEnv>>[0]): void {
  if (auth(c).adminUnlockedUntil === null) {
    throw forbidden(
      'Validez votre code de double authentification pour continuer.',
      'admin_locked',
    );
  }
}

export function auth(c: Parameters<MiddlewareHandler<AppEnv>>[0]): AuthContext {
  const a = c.get('auth');
  if (!a) throw unauthorized();
  return a;
}
