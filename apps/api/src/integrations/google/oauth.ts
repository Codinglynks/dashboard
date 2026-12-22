import { bytesToB64Url, randomToken } from '../../lib/crypto';

/**
 * Client OAuth 2.0 Google (flux « code » côté serveur + PKCE). Isolé pour être mocké en test.
 * Aucun secret n'est journalisé ici.
 */
export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

export interface GoogleCredentials {
  clientId: string;
  clientSecret: string;
}

export interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  id_token?: string;
  token_type?: string;
}

export class GoogleOAuthError extends Error {
  constructor(
    public code: string,
    public status: number,
  ) {
    super(`Google OAuth: ${code}`);
  }
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return bytesToB64Url(new Uint8Array(digest));
}

export function newPkce(): { verifier: string } {
  return { verifier: randomToken(48) };
}

export function buildAuthUrl(opts: {
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string;
  codeChallenge: string;
  /** Autorisation incrémentale : inclut les scopes déjà accordés. */
  incremental?: boolean;
  offline?: boolean;
  prompt?: 'consent' | 'select_account' | 'none';
  loginHint?: string;
}): string {
  const u = new URL(GOOGLE_AUTH_URL);
  u.searchParams.set('client_id', opts.clientId);
  u.searchParams.set('redirect_uri', opts.redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', opts.scopes.join(' '));
  u.searchParams.set('state', opts.state);
  u.searchParams.set('code_challenge', opts.codeChallenge);
  u.searchParams.set('code_challenge_method', 'S256');
  if (opts.incremental) u.searchParams.set('include_granted_scopes', 'true');
  if (opts.offline) u.searchParams.set('access_type', 'offline');
  if (opts.prompt) u.searchParams.set('prompt', opts.prompt);
  if (opts.loginHint) u.searchParams.set('login_hint', opts.loginHint);
  return u.toString();
}

async function tokenRequest(params: Record<string, string>): Promise<GoogleTokenResponse> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const data = (await res.json().catch(() => ({}))) as GoogleTokenResponse & { error?: string };
  if (!res.ok || !data.access_token) {
    throw new GoogleOAuthError(data.error ?? `http_${res.status}`, res.status);
  }
  return data;
}

export function exchangeCode(
  creds: GoogleCredentials,
  p: { code: string; verifier: string; redirectUri: string },
): Promise<GoogleTokenResponse> {
  return tokenRequest({
    grant_type: 'authorization_code',
    code: p.code,
    code_verifier: p.verifier,
    redirect_uri: p.redirectUri,
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
  });
}

export function refreshAccessToken(
  creds: GoogleCredentials,
  refreshToken: string,
): Promise<GoogleTokenResponse> {
  return tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
  });
}

/** Révoque un jeton (échec silencieux : le jeton est de toute façon supprimé côté Panel). */
export async function revokeToken(token: string): Promise<boolean> {
  try {
    const res = await fetch(GOOGLE_REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface IdTokenClaims {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  nonce?: string;
}

/**
 * Décode l'id_token reçu directement de Google lors de l'échange du code (canal TLS
 * serveur-à-serveur : la signature n'a pas à être revérifiée, cf. OIDC Core §3.1.3.7)
 * et contrôle l'audience, l'émetteur et l'expiration. L'utilisateur est identifié par `sub`.
 */
export function decodeIdToken(idToken: string, clientId: string): IdTokenClaims {
  const parts = idToken.split('.');
  if (parts.length !== 3 || !parts[1]) throw new GoogleOAuthError('invalid_id_token', 400);
  let payload: Record<string, unknown>;
  try {
    const json = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(json, (ch) => ch.charCodeAt(0))));
  } catch {
    throw new GoogleOAuthError('invalid_id_token', 400);
  }
  const iss = payload.iss;
  const aud = payload.aud;
  const exp = Number(payload.exp);
  if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') {
    throw new GoogleOAuthError('invalid_issuer', 400);
  }
  if (aud !== clientId) throw new GoogleOAuthError('invalid_audience', 400);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now())
    throw new GoogleOAuthError('expired_id_token', 400);
  if (typeof payload.sub !== 'string' || !payload.sub)
    throw new GoogleOAuthError('no_subject', 400);
  return {
    sub: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    email_verified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    nonce: typeof payload.nonce === 'string' ? payload.nonce : undefined,
  };
}

export const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

function b64UrlDecode(value: string): Uint8Array {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (ch) =>
    ch.charCodeAt(0),
  );
}

/**
 * id_token remis par le navigateur (FedCM) : contrairement à l'échange du code, il n'arrive pas
 * directement de Google, sa signature RS256 est donc vérifiée avec les clés publiques de Google.
 */
export async function verifyIdToken(idToken: string, clientId: string): Promise<IdTokenClaims> {
  const [header = '', payload = '', signature = ''] = idToken.split('.');
  let valid = false;
  try {
    const { alg, kid } = JSON.parse(new TextDecoder().decode(b64UrlDecode(header))) as {
      alg?: string;
      kid?: string;
    };
    if (alg !== 'RS256' || !kid) throw new GoogleOAuthError('invalid_id_token', 400);
    const res = await fetch(GOOGLE_CERTS_URL);
    if (!res.ok) throw new GoogleOAuthError('certs_unavailable', res.status);
    const { keys } = (await res.json()) as { keys: (JsonWebKey & { kid?: string })[] };
    const jwk = keys.find((k) => k.kid === kid);
    if (!jwk) throw new GoogleOAuthError('unknown_key', 400);
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
    valid = await crypto.subtle.verify(
      algorithm,
      key,
      b64UrlDecode(signature),
      new TextEncoder().encode(`${header}.${payload}`),
    );
  } catch (err) {
    if (err instanceof GoogleOAuthError) throw err;
    throw new GoogleOAuthError('invalid_id_token', 400);
  }
  if (!valid) throw new GoogleOAuthError('invalid_signature', 400);
  return decodeIdToken(idToken, clientId);
}
