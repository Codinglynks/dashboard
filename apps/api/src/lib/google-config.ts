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
