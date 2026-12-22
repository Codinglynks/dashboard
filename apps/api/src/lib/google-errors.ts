import { GoogleApiError } from '../integrations/google/api';
import { GoogleAccessError } from '../integrations/google/tokens';
import { HttpError } from './http';

/** Convertit les erreurs Google en erreurs HTTP exploitables par le frontend. */
export function mapGoogleError(err: unknown): HttpError | null {
  if (err instanceof GoogleAccessError) {
    switch (err.code) {
      case 'not_linked':
      case 'scope_missing':
        return new HttpError(
          409,
          'google_not_connected',
          "Cette fonctionnalité Google n'est pas connectée. Activez-la dans les paramètres.",
        );
      case 'reauth_required':
        return new HttpError(
          409,
          'google_reauth_required',
          'La connexion Google a expiré ou a été révoquée. Reconnectez-la dans les paramètres.',
        );
      default:
        return new HttpError(502, 'google_error', 'Google est momentanément indisponible');
    }
  }
  if (err instanceof GoogleApiError) {
    // Gmail signale aussi ses quotas par un 403 (rateLimitExceeded, userRateLimitExceeded…).
    if (/(rateLimit|quota)Exceeded/i.test(err.reason)) {
      return new HttpError(502, 'google_quota', 'Quota Google dépassé, réessayez plus tard');
    }
    if (err.status === 403 || err.status === 401) {
      return new HttpError(
        409,
        'google_not_connected',
        'Permission Google insuffisante. Reconnectez la fonctionnalité dans les paramètres.',
      );
    }
    if (err.status === 429) {
      return new HttpError(502, 'google_quota', 'Quota Google dépassé, réessayez plus tard');
    }
    return new HttpError(502, 'google_error', 'Erreur Google');
  }
  return null;
}

export async function guardGoogle<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw mapGoogleError(err) ?? err;
  }
}
