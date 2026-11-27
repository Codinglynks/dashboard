import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../types';

/** HTTPS déduit de l'URL de la requête (préfixe `__Host-` et attribut Secure uniquement en HTTPS). */
export function isSecure(c: Context<AppEnv>): boolean {
  return new URL(c.req.url).protocol === 'https:';
}

export type CookieKind = 'session' | 'csrf' | 'oauth';

export function cookieName(c: Context<AppEnv>, kind: CookieKind): string {
  return `${isSecure(c) ? '__Host-' : ''}${kind}`;
}

export function readCookie(c: Context<AppEnv>, kind: CookieKind): string | undefined {
  return getCookie(c, cookieName(c, kind));
}

export function writeCookie(
  c: Context<AppEnv>,
  kind: CookieKind,
  value: string,
  maxAgeSec: number,
): void {
  setCookie(c, cookieName(c, kind), value, {
    httpOnly: true,
    secure: isSecure(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: maxAgeSec,
  });
}

export function clearCookie(c: Context<AppEnv>, kind: CookieKind): void {
  deleteCookie(c, cookieName(c, kind), { path: '/', secure: isSecure(c) });
}
