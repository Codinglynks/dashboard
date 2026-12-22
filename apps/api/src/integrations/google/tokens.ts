import { featuresFromScopes, type GoogleFeature, FEATURE_REQUIRED_SCOPES } from '@panel/shared';
import type { Bindings } from '../../env';
import { getIdentity, identityContext, updateIdentityData, type IdentityRow } from '../../db/users';
import { decryptJson, encryptJson } from '../../lib/crypto';
import { googleCreds } from '../../lib/google-config';
import { writeLog } from '../../lib/logger';
import { GoogleOAuthError, refreshAccessToken } from './oauth';

/** Contenu chiffré de l'identité `google`. */
export interface GoogleData {
  refreshToken?: string;
  accessToken?: string;
  /** Epoch en secondes. */
  accessExpiresAt?: number;
  scopes: string[];
  email?: string;
  /** Vrai quand Google a refusé le refresh token (révoqué / expiré). */
  needsReauth?: boolean;
}

export class GoogleAccessError extends Error {
  constructor(
    public code: 'not_linked' | 'scope_missing' | 'reauth_required' | 'google_error',
    message?: string,
  ) {
    super(message ?? code);
  }
}

export async function readGoogleData(env: Bindings, identity: IdentityRow): Promise<GoogleData> {
  if (!identity.data_enc) return { scopes: [] };
  return decryptJson<GoogleData>(env, identityContext(identity), identity.data_enc);
}

export async function saveGoogleData(
  env: Bindings,
  identity: IdentityRow,
  data: GoogleData,
): Promise<void> {
  await updateIdentityData(
    env.DB,
    identity.id,
    await encryptJson(env, identityContext(identity), data),
  );
}

export function scopesFromResponse(scope: string | undefined): string[] {
  return (scope ?? '').split(/\s+/).filter(Boolean);
}

export function featuresOf(data: GoogleData): Record<GoogleFeature, boolean> {
  return featuresFromScopes(data.scopes);
}

/**
 * Retourne un jeton d'accès valide pour la fonctionnalité demandée, en le rafraîchissant au besoin.
 * Vérifie que l'utilisateur n'a pas décoché le scope sur l'écran de consentement.
 */
export async function getAccessToken(
  env: Bindings,
  userId: string,
  feature: GoogleFeature,
  opts: { forceRefresh?: boolean } = {},
): Promise<string> {
  const creds = googleCreds(env);
  if (!creds) throw new GoogleAccessError('not_linked');
  const identity = await getIdentity(env.DB, userId, 'google');
  if (!identity) throw new GoogleAccessError('not_linked');
  const data = await readGoogleData(env, identity);
  const missing = FEATURE_REQUIRED_SCOPES[feature].some((s) => !data.scopes.includes(s));
  if (missing) throw new GoogleAccessError('scope_missing');
  if (data.needsReauth || !data.refreshToken) throw new GoogleAccessError('reauth_required');

  const now = Math.floor(Date.now() / 1000);
  if (!opts.forceRefresh && data.accessToken && (data.accessExpiresAt ?? 0) - 60 > now) {
    return data.accessToken;
  }
  try {
    const tok = await refreshAccessToken(creds, data.refreshToken);
    const next: GoogleData = {
      ...data,
      accessToken: tok.access_token,
      accessExpiresAt: now + tok.expires_in,
      // Google peut restreindre les scopes lors d'un refresh : on se cale sur la réponse.
      scopes: tok.scope ? scopesFromResponse(tok.scope) : data.scopes,
      refreshToken: tok.refresh_token ?? data.refreshToken,
    };
    await saveGoogleData(env, identity, next);
    return tok.access_token;
  } catch (err) {
    if (err instanceof GoogleOAuthError && err.code === 'invalid_grant') {
      await saveGoogleData(env, identity, {
        ...data,
        accessToken: undefined,
        accessExpiresAt: undefined,
        needsReauth: true,
      });
      await writeLog(env.DB, {
        level: 'warn',
        category: 'sync',
        event: 'google_token_expired',
        userId,
        method: 'google',
        detail: { feature },
      });
      throw new GoogleAccessError('reauth_required');
    }
    throw new GoogleAccessError('google_error', err instanceof Error ? err.message : undefined);
  }
}
