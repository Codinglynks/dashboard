/**
 * Connexion Google par FedCM : le navigateur affiche lui-même le choix du compte, sans quitter la page et
 * sans script de Google. Sert uniquement à se reconnecter à un compte déjà rattaché (l'id_token n'apporte
 * que l'identité) ; les autorisations Agenda et Gmail passent toujours par la redirection OAuth.
 */
import type { GoogleFedcmStart, LoginResult } from '@panel/shared';
import { api } from '../../api';

/** Configuration FedCM « bouton » de Google, celle de sa propre bibliothèque de connexion. */
const CONFIG_URL = 'https://accounts.google.com/gsi/fedcm/config/active.json';

/** Sans FedCM (Firefox, Safari), le bouton garde la redirection vers Google. */
export function fedcmSupported(): boolean {
  return 'IdentityCredential' in window;
}

/** Le jeton est un JWT, ou un objet (éventuellement sérialisé) `{ id_token }`. */
function idToken(token: unknown): string {
  if (typeof token !== 'string') return (token as { id_token: string }).id_token;
  try {
    return (JSON.parse(token) as { id_token: string }).id_token;
  } catch {
    return token;
  }
}

/** Demande le compte au navigateur ; null si la demande est fermée ou refusée. */
async function requestIdToken({ clientId, nonce }: GoogleFedcmStart): Promise<string | null> {
  const options = {
    mediation: 'required',
    identity: {
      context: 'signin',
      mode: 'active',
      providers: [
        {
          configURL: CONFIG_URL,
          clientId,
          fields: ['name', 'email', 'picture'],
          params: {
            response_type: 'id_token',
            scope: 'email profile openid',
            ss_domain: window.location.origin,
            nonce,
          },
        },
      ],
    },
  };
  try {
    const credential = (await navigator.credentials.get(options as CredentialRequestOptions)) as
      (Credential & { token?: unknown }) | null;
    return credential?.token ? idToken(credential.token) : null;
  } catch {
    return null;
  }
}

/** Connexion complète ; null si FedCM n'a rien donné (l'appelant revient alors à la redirection). */
export async function loginWithFedcm(): Promise<LoginResult | null> {
  const start = await api.post<GoogleFedcmStart>('/api/auth/google/fedcm/start');
  const token = await requestIdToken(start);
  return token ? api.post<LoginResult>('/api/auth/google/fedcm', { token }) : null;
}
