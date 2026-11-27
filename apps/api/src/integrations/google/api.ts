import type { GoogleFeature } from '@panel/shared';
import type { Bindings } from '../../env';
import { getAccessToken } from './tokens';

export class GoogleApiError extends Error {
  constructor(
    public status: number,
    public reason: string,
  ) {
    super(`Google API ${status}: ${reason}`);
  }
}

/** Appel JSON d'une API Google avec jeton Bearer. Ne journalise jamais le contenu. */
export async function googleJson<T>(
  token: string,
  url: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T | null> {
  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 204) return null;
  const data = (await res.json().catch(() => null)) as
    (T & { error?: { message?: string; errors?: { reason?: string }[] } }) | null;
  if (!res.ok) {
    const reason = data?.error?.errors?.[0]?.reason ?? `http_${res.status}`;
    throw new GoogleApiError(res.status, reason);
  }
  return data;
}

/**
 * Exécute `fn` avec un jeton valide ; en cas de 401 (jeton révoqué côté Google avant
 * son expiration), force un rafraîchissement puis réessaie une fois.
 */
export async function withGoogle<T>(
  env: Bindings,
  userId: string,
  feature: GoogleFeature,
  fn: (token: string) => Promise<T>,
): Promise<T> {
  const token = await getAccessToken(env, userId, feature);
  try {
    return await fn(token);
  } catch (err) {
    if (err instanceof GoogleApiError && err.status === 401) {
      const fresh = await getAccessToken(env, userId, feature, { forceRefresh: true });
      return fn(fresh);
    }
    throw err;
  }
}
