import type { GoogleFeature } from '@panel/shared';
import type { Bindings } from '../env';

export interface GoogleCreds {
  clientId: string;
  clientSecret: string;
}

/**
 * L'intégration Google est optionnelle : si GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET sont omis
 * (ou vides), elle est ignorée — pas de connexion Google, ni Calendar, ni Gmail — et le reste
 * de l'application fonctionne normalement.
 */
export function googleCreds(
  env: Pick<Bindings, 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>,
): GoogleCreds | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function googleEnabled(
  env: Pick<Bindings, 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>,
): boolean {
  return googleCreds(env) !== null;
}

/** `DISABLE_GMAIL=true` (ou `1`) : seule l'intégration Gmail est coupée, Calendar et la connexion restent. */
export function gmailDisabled(env: Pick<Bindings, 'DISABLE_GMAIL'>): boolean {
  return ['true', '1', 'yes', 'oui'].includes(env.DISABLE_GMAIL?.trim().toLowerCase() ?? '');
}

export function gmailEnabled(
  env: Pick<Bindings, 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET' | 'DISABLE_GMAIL'>,
): boolean {
  return googleEnabled(env) && !gmailDisabled(env);
}

/** Fonctionnalités Google effectives : Gmail est masqué quand il est désactivé sur l'instance. */
export function effectiveFeatures(
  env: Pick<Bindings, 'DISABLE_GMAIL'>,
  features: Record<GoogleFeature, boolean>,
): Record<GoogleFeature, boolean> {
  return gmailDisabled(env)
    ? { ...features, gmail: false, gmail_send: false, gmail_modify: false }
    : features;
}
