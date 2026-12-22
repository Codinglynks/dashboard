import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin, Client, connectGoogle, resetDb } from './helpers';
import {
  googleOAuthHandler,
  installFetchMock,
  json,
  newGoogleState,
  type GoogleMockState,
} from './mocks';

let mock: ReturnType<typeof installFetchMock>;
let google: GoogleMockState;
let keys: CryptoKeyPair;
let jwk: JsonWebKey;

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const encode = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)));

async function signedToken(claims: Record<string, unknown>, pair = keys): Promise<string> {
  const data = `${encode({ alg: 'RS256', kid: 'k1' })}.${encode({
    iss: 'https://accounts.google.com',
    aud: 'test-client-id',
    exp: Math.floor(Date.now() / 1000) + 3600,
    sub: 'google-sub-1',
    ...claims,
  })}`;
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    pair.privateKey,
    new TextEncoder().encode(data),
  );
  return `${data}.${b64url(new Uint8Array(signature))}`;
}

const generate = () =>
  crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  ) as Promise<CryptoKeyPair>;

beforeAll(async () => {
  keys = await generate();
  jwk = (await crypto.subtle.exportKey('jwk', keys.publicKey)) as JsonWebKey;
});

beforeEach(async () => {
  await resetDb();
  google = newGoogleState();
  const oauth = googleOAuthHandler(google);
  mock = installFetchMock((call) =>
    call.url.pathname === '/oauth2/v3/certs'
      ? json({ keys: [{ ...jwk, kid: 'k1' }] })
      : oauth(call),
  );
});
afterEach(() => mock.restore());

async function start(client: Client): Promise<string> {
  const res = await client.post('/api/auth/google/fedcm/start', {});
  expect(res.status).toBe(200);
  expect(res.body.clientId).toBe('test-client-id');
  return res.body.nonce;
}

async function linkedAccount(): Promise<void> {
  const admin = await bootstrapAdmin('admin');
  await connectGoogle(admin, 'calendar');
}

async function visitor(): Promise<Client> {
  const client = new Client();
  await client.get('/api/auth/session');
  return client;
}

describe('connexion Google par FedCM', () => {
  it('ouvre une session pour un compte rattaché, et le nonce ne sert qu’une fois', async () => {
    await linkedAccount();
    const client = await visitor();
    const token = await signedToken({ nonce: await start(client) });
    const res = await client.post('/api/auth/google/fedcm', { token });
    expect(res.body).toEqual({ status: 'ok' });
    expect((await client.get('/api/auth/session')).body.authenticated).toBe(true);

    const replay = await (await visitor()).post('/api/auth/google/fedcm', { token });
    expect(replay.status).toBe(401);
  });

  it('refuse un compte Google non rattaché', async () => {
    const client = await visitor();
    const token = await signedToken({ nonce: await start(client), sub: 'inconnu' });
    const res = await client.post('/api/auth/google/fedcm', { token });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('google_not_linked');
  });

  it('refuse une signature, une audience ou un nonce invalides', async () => {
    await linkedAccount();
    const other = await generate();
    for (const build of [
      (nonce: string) => signedToken({ nonce }, other),
      (nonce: string) => signedToken({ nonce, aud: 'autre-client' }),
      () => signedToken({ nonce: 'inventé' }),
    ]) {
      const client = await visitor();
      const token = await build(await start(client));
      expect((await client.post('/api/auth/google/fedcm', { token })).status).toBe(401);
      expect((await client.get('/api/auth/session')).body.authenticated).toBe(false);
    }
  });

  it('refuse un nonce émis pour un autre navigateur', async () => {
    await linkedAccount();
    const token = await signedToken({ nonce: await start(await visitor()) });
    const res = await (await visitor()).post('/api/auth/google/fedcm', { token });
    expect(res.status).toBe(401);
  });
});
