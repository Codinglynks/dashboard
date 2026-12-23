import type { Context } from 'hono';
import type { ZodType } from 'zod';
import type { ApiErrorBody } from '@panel/shared';
import type { AppEnv } from '../types';

export class HttpError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 422 | 429 | 500 | 502 | 503,
    public code: string,
    message: string,
    public headers?: Record<string, string>,
    public issues?: { path: string; message: string }[],
  ) {
    super(message);
  }

  toBody(): ApiErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.issues ? { issues: this.issues } : {}),
      },
    };
  }
}

export const badRequest = (message: string, code = 'bad_request') =>
  new HttpError(400, code, message);
export const unauthorized = (message = 'Authentification requise', code = 'unauthorized') =>
  new HttpError(401, code, message);
export const forbidden = (message = 'Accès refusé', code = 'forbidden') =>
  new HttpError(403, code, message);
export const notFound = (message = 'Introuvable', code = 'not_found') =>
  new HttpError(404, code, message);
export const conflict = (message: string, code = 'conflict') => new HttpError(409, code, message);

export function tooManyRequests(retryAfter: number): HttpError {
  return new HttpError(429, 'rate_limited', 'Trop de tentatives. Réessayez plus tard.', {
    'Retry-After': String(Math.max(1, retryAfter)),
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyZod<T> = ZodType<T, any>;

/** Lit et valide le corps JSON de la requête avec un schéma zod partagé. */
export async function parseJson<T>(c: Context<AppEnv>, schema: AnyZod<T>) {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw badRequest('Corps JSON invalide', 'invalid_json');
  }
  return validate(schema, raw);
}

export function validate<T>(schema: AnyZod<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new HttpError(
      400,
      'validation_error',
      'Données invalides',
      undefined,
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return result.data;
}

export function getIp(c: Context<AppEnv>): string {
  return (
    c.req.header('CF-Connecting-IP') ??
    c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'unknown'
  );
}

/** Groupes d'une adresse IPv6, ou null (IPv4, adresse illisible). */
function ipv6Groups(ip: string): string[] | null {
  const [head = '', tail, extra] = ip.split('::');
  if (!ip.includes(':') || extra !== undefined) return null;
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const missing = tail === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array<string>(Math.max(0, missing)).fill('0'), ...right];
}

/**
 * Adresse à retenir pour les limites de tentatives : l'IPv4, ou le réseau /64 en IPv6 (un seul abonné y dispose de
 * milliards d'adresses).
 */
export function clientNetwork(c: Context<AppEnv>): string {
  const ip = getIp(c).toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mapped) return mapped[1]!;
  const groups = ipv6Groups(ip);
  if (!groups) return ip;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

/** Termine une tâche après la réponse (waitUntil), ou l'attend hors Worker (tests). */
export async function inBackground(c: Context<AppEnv>, p: Promise<unknown>): Promise<void> {
  const settled = p.catch(() => undefined);
  try {
    c.executionCtx.waitUntil(settled);
  } catch {
    await settled;
  }
}
