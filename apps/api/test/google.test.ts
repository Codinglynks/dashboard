import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getAccessToken, GoogleAccessError } from '../src/integrations/google/tokens';
import { createInvitation } from '../src/services/invitations';
import { bootstrapAdmin, Client, PASSWORD, registerUser, resetDb } from './helpers';
import {
  googleOAuthHandler,
  installFetchMock,
  newGoogleState,
  SCOPE,
  type GoogleMockState,
} from './mocks';

let mock: ReturnType<typeof installFetchMock>;
let google: GoogleMockState;

beforeEach(async () => {
  await resetDb();
  google = newGoogleState();
  mock = installFetchMock(googleOAuthHandler(google));
});
afterEach(() => mock.restore());

function stateFromUrl(url: string): URL {
  return new URL(url);
}

/** Simule le retour de Google sur le callback. */
async function callback(client: Client, state: string, extra = 'code=auth-code') {
  return client.raw('GET', `/api/auth/google/callback?${extra}&state=${encodeURIComponent(state)}`);
}

async function connect(
  client: Client,
  feature: 'calendar' | 'gmail' | 'gmail_send' | 'gmail_modify' | null,
) {
  const res = await client.post('/api/google/connect', { feature });
  expect(res.status).toBe(200);
  return stateFromUrl(res.body.url);
}

async function googleLoginStart(client: Client) {
  const res = await client.raw('GET', '/api/auth/google/login');
  expect(res.status).toBe(302);
  return new URL(res.headers.get('Location')!);
}

async function userId(username: string): Promise<string> {
  const row = await env.DB.prepare(
    "SELECT user_id FROM identities WHERE provider = 'password' AND provider_subject = ?",
  )
    .bind(username)
    .first<{ user_id: string }>();
  return row!.user_id;
}

describe('autorisation incrémentale Google', () => {
  it('demande Calendar avec les bons paramètres puis active la fonctionnalité', async () => {
    const admin = await bootstrapAdmin('admin');
    const url = await connect(admin, 'calendar');
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('include_granted_scopes')).toBe('true');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://panel.test/api/auth/google/callback',
    );
    expect(url.searchParams.get('scope')).toContain(SCOPE.calendarEvents);
    expect(url.searchParams.get('scope')).not.toContain('gmail');

    const res = await callback(admin, url.searchParams.get('state')!);
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/settings?google=ok');

    const status = await admin.get('/api/google/status');
    expect(status.body).toMatchObject({
      linked: true,
      email: 'alice@example.com',
      features: { calendar: true, gmail: false, gmail_send: false, gmail_modify: false },
      needsReauth: false,
    });

    // Aucun jeton en clair en base.
    const rows = await env.DB.prepare("SELECT * FROM identities WHERE provider = 'google'").all();
    const dump = JSON.stringify(rows.results);
    expect(dump).not.toContain('refresh-token-secret-1');
    expect(dump).not.toContain('access-1');
  });

  it('Gmail ne demande que gmail.readonly ; gmail.send et gmail.modify seulement à la demande', async () => {
    const admin = await bootstrapAdmin('admin');
    const gm = await connect(admin, 'gmail');
    expect(gm.searchParams.get('scope')).toContain(SCOPE.gmailReadonly);
    expect(gm.searchParams.get('scope')).not.toContain(SCOPE.gmailSend);
    const send = await connect(admin, 'gmail_send');
    expect(send.searchParams.get('scope')).toContain(SCOPE.gmailSend);
    expect(send.searchParams.get('scope')).not.toContain(SCOPE.gmailReadonly);
    expect(gm.searchParams.get('scope')).not.toContain(SCOPE.gmailModify);
    const modify = await connect(admin, 'gmail_modify');
    expect(modify.searchParams.get('scope')).toContain(SCOPE.gmailModify);
    expect(modify.searchParams.get('scope')).not.toContain(SCOPE.gmailSend);
  });

  it('le simple rattachement ne demande que openid email profile', async () => {
    const admin = await bootstrapAdmin('admin');
    const url = await connect(admin, null);
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('access_type')).toBeNull();
  });

  it("signale un scope décoché par l'utilisateur", async () => {
    const admin = await bootstrapAdmin('admin');
    google.grantedScope = 'openid email profile'; // l'utilisateur a tout décoché
    const url = await connect(admin, 'calendar');
    const res = await callback(admin, url.searchParams.get('state')!);
    expect(res.headers.get('Location')).toBe('/settings?google=partial&missing=calendar');
    const status = await admin.get('/api/google/status');
    expect(status.body.features.calendar).toBe(false);
    await expect(getAccessToken(env, await userId('admin'), 'calendar')).rejects.toMatchObject({
      code: 'scope_missing',
    });
  });

  it('révoque la connexion et efface les jetons', async () => {
    const admin = await bootstrapAdmin('admin');
    const url = await connect(admin, 'calendar');
    await callback(admin, url.searchParams.get('state')!);
    const res = await admin.post('/api/google/revoke');
    expect(res.status).toBe(200);
    expect(mock.calls.some((c) => c.url.pathname === '/revoke')).toBe(true);
    const status = await admin.get('/api/google/status');
    expect(status.body.features.calendar).toBe(false);
    // L'identité de connexion est conservée.
    expect(status.body.linked).toBe(true);
  });
});

describe('rafraîchissement des jetons', () => {
  it('rafraîchit automatiquement un jeton expiré', async () => {
    const admin = await bootstrapAdmin('admin');
    const url = await connect(admin, 'calendar');
    await callback(admin, url.searchParams.get('state')!);
    const uid = await userId('admin');

    const first = await getAccessToken(env, uid, 'calendar');
    expect(first).toBe('access-1'); // mis en cache, pas de refresh
    expect(await getAccessToken(env, uid, 'calendar')).toBe('access-1');

    const forced = await getAccessToken(env, uid, 'calendar', { forceRefresh: true });
    expect(forced).toBe('access-2');
  });

  it('marque la connexion à refaire quand Google répond invalid_grant', async () => {
    const admin = await bootstrapAdmin('admin');
    const url = await connect(admin, 'calendar');
    await callback(admin, url.searchParams.get('state')!);
    const uid = await userId('admin');

    google.refreshError = 'invalid_grant';
    await expect(
      getAccessToken(env, uid, 'calendar', { forceRefresh: true }),
    ).rejects.toBeInstanceOf(GoogleAccessError);
    const status = await admin.get('/api/google/status');
    expect(status.body.needsReauth).toBe(true);
    const logs = await env.DB.prepare(
      "SELECT * FROM logs WHERE event = 'google_token_expired'",
    ).all();
    expect(logs.results.length).toBe(1);
    expect(JSON.stringify(logs.results)).not.toContain('refresh-token-secret-1');
  });
});

describe('connexion avec Google', () => {
  async function linkedAdmin() {
    const admin = await bootstrapAdmin('admin');
    const url = await connect(admin, null);
    await callback(admin, url.searchParams.get('state')!);
    return admin;
  }

  it('connecte un compte rattaché (identifié par `sub`) avec PKCE et state', async () => {
    await linkedAdmin();
    const visitor = new Client('198.51.100.5');
    const url = await googleLoginStart(visitor);
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    const res = await callback(visitor, url.searchParams.get('state')!);
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/');
    const me = await visitor.get('/api/auth/session');
    expect(me.body.authenticated).toBe(true);
    expect(me.body.user.role).toBe('admin');
    // Le verifier PKCE a bien été transmis à l'échange de code.
    const tokenCall = mock.calls.filter((c) => c.url.pathname === '/token').at(-1)!;
    expect(new URLSearchParams(tokenCall.body).get('code_verifier')!.length).toBeGreaterThan(40);
  });

  it("refuse une identité Google non rattachée (pas d'inscription automatique)", async () => {
    await bootstrapAdmin('admin');
    google.sub = 'inconnu';
    const visitor = new Client('198.51.100.6');
    const url = await googleLoginStart(visitor);
    const res = await callback(visitor, url.searchParams.get('state')!);
    expect(res.headers.get('Location')).toBe('/login?error=google_not_linked');
    expect((await visitor.get('/api/account')).status).toBe(401);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it("n'identifie jamais par l'e-mail : même e-mail, `sub` différent = refusé", async () => {
    await linkedAdmin(); // sub google-sub-1, alice@example.com
    google.sub = 'attaquant-sub';
    google.email = 'alice@example.com';
    const visitor = new Client('198.51.100.7');
    const url = await googleLoginStart(visitor);
    const res = await callback(visitor, url.searchParams.get('state')!);
    expect(res.headers.get('Location')).toBe('/login?error=google_not_linked');
  });

  it('refuse un compte désactivé', async () => {
    await linkedAdmin();
    await env.DB.prepare('UPDATE users SET active = 0').run();
    const visitor = new Client('198.51.100.8');
    const url = await googleLoginStart(visitor);
    const res = await callback(visitor, url.searchParams.get('state')!);
    expect(res.headers.get('Location')).toBe('/login?error=google_not_linked');
    expect((await visitor.get('/api/account')).status).toBe(401);
  });

  it('refuse un state rejoué, inconnu ou lié à un autre navigateur', async () => {
    await linkedAdmin();
    const visitor = new Client('198.51.100.9');
    const url = await googleLoginStart(visitor);
    const state = url.searchParams.get('state')!;

    // Autre navigateur (pas le cookie de liaison)
    const other = new Client('198.51.100.10');
    const stolen = await callback(other, state);
    expect(stolen.headers.get('Location')).toBe('/login?error=invalid_state');

    // Le state a été consommé même en cas d'échec : le vrai navigateur ne peut plus l'utiliser.
    const url2 = await googleLoginStart(visitor);
    const state2 = url2.searchParams.get('state')!;
    const ok = await callback(visitor, state2);
    expect(ok.headers.get('Location')).toBe('/');
    const replay = await callback(visitor, state2);
    expect(replay.headers.get('Location')).toBe('/login?error=invalid_state');

    const unknown = await callback(visitor, 'state-bidon');
    expect(unknown.headers.get('Location')).toBe('/login?error=invalid_state');
  });

  it('rejette un id_token dont l’audience est incorrecte', async () => {
    await linkedAdmin();
    google.audience = 'autre-client';
    const visitor = new Client('198.51.100.11');
    const url = await googleLoginStart(visitor);
    const res = await callback(visitor, url.searchParams.get('state')!);
    expect(res.headers.get('Location')).toBe('/login?error=google_error');
    expect((await visitor.get('/api/account')).status).toBe(401);
  });

  it('empêche de rattacher le même compte Google à deux utilisateurs', async () => {
    await linkedAdmin();
    const inv = await createInvitation(env, { kind: 'invite', createdBy: null });
    const bob = new Client('198.51.100.12');
    await bob.post('/api/auth/register', {
      token: inv.token,
      username: 'bob',
      password: PASSWORD,
      displayName: 'Bob',
      acceptPrivacy: true,
    });
    const url = await connect(bob, null);
    const res = await callback(bob, url.searchParams.get('state')!);
    expect(res.headers.get('Location')).toContain('google_already_linked');
  });

  it('empêche de détacher la dernière méthode de connexion', async () => {
    const bob = await registerUser('bob', '198.51.100.13');
    const url = await connect(bob, null);
    await callback(bob, url.searchParams.get('state')!);
    const info = await bob.get('/api/account');
    expect(info.body.identities).toHaveLength(2);
    const google = info.body.identities.find((i: any) => i.provider === 'google');
    const password = info.body.identities.find((i: any) => i.provider === 'password');
    expect((await bob.del(`/api/account/identities/${google.id}`)).status).toBe(200);
    const last = await bob.del(`/api/account/identities/${password.id}`);
    expect(last.status).toBe(409);
    expect(last.body.error.code).toBe('last_identity');
  });
});
