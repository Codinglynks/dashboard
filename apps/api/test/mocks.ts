import { vi } from 'vitest';

export interface RecordedCall {
  url: URL;
  method: string;
  body: string;
  headers: Headers;
}

export type MockHandler = (call: RecordedCall) => Response | Promise<Response> | undefined;

/**
 * Remplace `fetch` global (utilisé par le Worker en test : même isolat) afin de simuler
 * Google, Gmail, Calendar et École Directe. Aucune requête réseau réelle n'est émise.
 */
export function installFetchMock(handler: MockHandler) {
  const calls: RecordedCall[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const req = new Request(input as RequestInfo, init);
    const call: RecordedCall = {
      url: new URL(req.url),
      method: req.method,
      body: req.method === 'GET' || req.method === 'HEAD' ? '' : await req.text(),
      headers: req.headers,
    };
    calls.push(call);
    const res = await handler(call);
    if (!res) throw new Error(`Appel réseau non simulé : ${call.method} ${call.url.toString()}`);
    return res;
  });
  return { calls, restore: () => spy.mockRestore() };
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function makeIdToken(claims: Record<string, unknown>): string {
  const payload = {
    iss: 'https://accounts.google.com',
    aud: 'test-client-id',
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims,
  };
  return `${b64url(JSON.stringify({ alg: 'RS256' }))}.${b64url(JSON.stringify(payload))}.sig`;
}

export const SCOPE = {
  calendarEvents: 'https://www.googleapis.com/auth/calendar.events',
  calendarReadonly: 'https://www.googleapis.com/auth/calendar.readonly',
  gmailReadonly: 'https://www.googleapis.com/auth/gmail.readonly',
  gmailSend: 'https://www.googleapis.com/auth/gmail.send',
};

export interface GoogleMockState {
  /** Sujet renvoyé dans l'id_token. */
  sub: string;
  email: string;
  /** Scopes renvoyés par le endpoint token (simule un scope décoché). */
  grantedScope: string;
  refreshToken: string | null;
  /** Si défini, le refresh répond invalid_grant. */
  refreshError: string | null;
  accessTokenCounter: number;
  /** Audience de l'id_token (par défaut le client de test). */
  audience: string;
}

export function newGoogleState(over: Partial<GoogleMockState> = {}): GoogleMockState {
  return {
    sub: 'google-sub-1',
    email: 'alice@example.com',
    grantedScope: `openid email profile ${SCOPE.calendarEvents} ${SCOPE.calendarReadonly}`,
    refreshToken: 'refresh-token-secret-1',
    refreshError: null,
    accessTokenCounter: 0,
    audience: 'test-client-id',
    ...over,
  };
}

/** Handler de base pour les endpoints OAuth Google ; à composer avec d'autres handlers. */
export function googleOAuthHandler(state: GoogleMockState): MockHandler {
  return (call) => {
    if (call.url.origin === 'https://oauth2.googleapis.com' && call.url.pathname === '/token') {
      const p = new URLSearchParams(call.body);
      if (p.get('grant_type') === 'authorization_code') {
        if (!p.get('code_verifier')) return json({ error: 'invalid_request' }, 400);
        return json({
          access_token: `access-${++state.accessTokenCounter}`,
          expires_in: 3600,
          ...(state.refreshToken ? { refresh_token: state.refreshToken } : {}),
          scope: state.grantedScope,
          id_token: makeIdToken({
            sub: state.sub,
            email: state.email,
            email_verified: true,
            aud: state.audience,
          }),
        });
      }
      if (p.get('grant_type') === 'refresh_token') {
        if (state.refreshError) return json({ error: state.refreshError }, 400);
        return json({
          access_token: `access-${++state.accessTokenCounter}`,
          expires_in: 3600,
          scope: state.grantedScope,
        });
      }
    }
    if (call.url.origin === 'https://oauth2.googleapis.com' && call.url.pathname === '/revoke') {
      return json({});
    }
    return undefined;
  };
}
