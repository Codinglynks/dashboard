/**
 * Preuve jointe aux connexions et créations de compte (services/official-client.ts) : Turnstile sur le site, attestation
 * matérielle dans l'application Android.
 */

/** Jeton Turnstile, à usage unique. */
export const TURNSTILE_HEADER = 'X-Panel-Turnstile';
/** Certificats de la clé attestée, en base64, séparés par des virgules. */
export const APP_ATTESTATION_HEADER = 'X-Panel-Attestation';

/** Défi à faire attester par la puce du téléphone ; null : la vérification n'est pas activée. */
export interface AppChallenge {
  challenge: string | null;
}
