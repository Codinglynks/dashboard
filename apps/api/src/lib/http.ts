import type { Context } from 'hono';
import type { ZodType, ZodTypeDef } from 'zod';
import type { ApiErrorBody } from '@panel/shared';
import type { AppEnv } from '../types';

export class HttpError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 410 | 422 | 429 | 500 | 502 | 503,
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
type AnyZod<T> = ZodType<T, ZodTypeDef, any>;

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

export function nowIso(): string {
  return new Date().toISOString();
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}
