import { env } from 'cloudflare:test';
import { SecurityLevel, VerifiedBootState } from '@peculiar/asn1-android';
import { APP_ATTESTATION_HEADER, TURNSTILE_HEADER } from '@panel/shared';
import { SettingsService } from '@simplewebauthn/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup } from '../src/cron';
import type { Bindings } from '../src/env';
import { FakePhone, trustTestAuthority, type KeyTraits } from './authenticator';
import { Client, ORIGIN, PASSWORD, registerUser, resetDb } from './helpers';
import { installFetchMock, json } from './mocks';

const bindings = env as unknown as Bindings;
const googleRoots = SettingsService.getRootCertificates({ identifier: 'android-key' });
let revoked: Record<string, unknown> | null;
let siteverify: () => Response;
let mock: ReturnType<typeof installFetchMock>;

beforeEach(async () => {
  await resetDb();
  await trustTestAuthority();
  await registerUser('lea');
  revoked = {};
  siteverify = () => json({ success: true });
  mock = installFetchMock((call) => {
    if (call.url.hostname === 'challenges.cloudflare.com') return siteverify();
    if (call.url.hostname === 'android.googleapis.com') {
      return revoked ? json({ entries: revoked }) : new Response('', { status: 500 });
    }
    return undefined;
  });
  bindings.TURNSTILE_SITE_KEY = 'site-key';
  bindings.TURNSTILE_SECRET_KEY = 'secret-key';
});
afterEach(() => {
  mock.restore();
  delete bindings.TURNSTILE_SITE_KEY;
  delete bindings.TURNSTILE_SECRET_KEY;
});

async function post(path: string, headers: Record<string, string>, body: unknown = {}) {
  const client = new Client();
  const res = await client.raw('POST', path, {
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': await client.refreshCsrf(),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

const credentials = { username: 'lea', password: PASSWORD };
const fromSite = (headers: Record<string, string> = {}) =>
  post('/api/auth/login', { Origin: ORIGIN, ...headers }, credentials);
const fromApp = (attestation?: string) =>
  post(
    '/api/auth/login',
    attestation === undefined ? {} : { [APP_ATTESTATION_HEADER]: attestation },
    credentials,
  );
const challenge = async () => (await post('/api/auth/app-challenge', {})).body.challenge as string;
const attested = async (traits: KeyTraits = {}) =>
  fromApp(await new FakePhone().attest(await challenge(), traits));

/** Raison journalisée du dernier refus. */
async function reason(event = 'client_check_failed'): Promise<string | undefined> {
  const row = await env.DB.prepare('SELECT detail FROM logs WHERE event = ? ORDER BY id DESC')
    .bind(event)
    .first<{ detail: string }>();
  return row ? JSON.parse(row.detail).reason : undefined;
}

describe('sans clés Turnstile', () => {
  it('rien n’est vérifié ni demandé', async () => {
    delete bindings.TURNSTILE_SECRET_KEY;
    expect((await new Client().get('/api/auth/config')).body.turnstileSiteKey).toBeNull();
    expect(await challenge()).toBeNull();
    expect((await fromSite()).status).toBe(200);
    expect((await fromApp()).status).toBe(200);
    expect(mock.calls).toHaveLength(0);
  });
});

describe('site', () => {
  it('donne la clé publique, jamais le secret', async () => {
    const { body } = await new Client().get('/api/auth/config');
    expect(body.turnstileSiteKey).toBe('site-key');
    expect(JSON.stringify(body)).not.toContain('secret-key');
  });

  it('accepte un jeton validé par Cloudflare', async () => {
    expect((await fromSite({ [TURNSTILE_HEADER]: 'jeton' })).status).toBe(200);
    expect(JSON.parse(mock.calls[0]!.body)).toEqual({
      secret: 'secret-key',
      response: 'jeton',
      remoteip: '203.0.113.10',
    });
  });

  it('refuse un jeton absent, trop long ou refusé', async () => {
    const missing = await fromSite();
    expect([missing.status, missing.body.error.code]).toEqual([403, 'client_check_failed']);
    expect((await fromSite({ [TURNSTILE_HEADER]: 'x'.repeat(2049) })).status).toBe(403);
    expect(mock.calls).toHaveLength(0);
    siteverify = () => json({ success: false, 'error-codes': ['timeout-or-duplicate'] });
    expect((await fromSite({ [TURNSTILE_HEADER]: 'jeton' })).status).toBe(403);
    expect(await reason()).toBe('timeout-or-duplicate');
  });

  it('laisse passer si Cloudflare est en panne ou si le secret est faux', async () => {
    siteverify = () => new Response('panne', { status: 500 });
    expect((await fromSite({ [TURNSTILE_HEADER]: 'jeton' })).status).toBe(200);
    siteverify = () => json({ success: false, 'error-codes': ['invalid-input-secret'] });
    expect((await fromSite({ [TURNSTILE_HEADER]: 'jeton' })).status).toBe(200);
    expect(await reason('client_check_unavailable')).toBe('invalid-input-secret');
  });

  it.each([
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/reset-password',
    '/api/auth/ecoledirecte/login',
    '/api/auth/ecoledirecte/register',
  ])('protège %s', async (path) => {
    for (const headers of [{ Origin: ORIGIN }, { 'Sec-Fetch-Site': 'same-origin' }, {}]) {
      const res = await post(path, headers as Record<string, string>);
      expect(res.body.error.code).toBe('client_check_failed');
    }
  });
});

describe('application Android', () => {
  it('accepte l’application publiée, sur un téléphone non modifié', async () => {
    expect((await attested()).status).toBe(200);
  });

  it('accepte une clé sans empreinte et un téléphone aux correctifs anciens', async () => {
    const hardware = { noAuthRequired: null, userAuthType: undefined, osPatchLevel: 202001 };
    expect((await attested({ hardware })).status).toBe(200);
  });

  it('refuse l’absence de preuve, même avec un jeton Turnstile', async () => {
    expect((await fromApp()).status).toBe(403);
    const res = await post('/api/auth/login', { [TURNSTILE_HEADER]: 'jeton' }, credentials);
    expect(res.status).toBe(403);
    expect(await reason()).toBe('missing');
  });

  it.each<[string, KeyTraits, string]>([
    ['une autre application', { packageName: 'com.exemple.robot' }, 'unknown_application'],
    ['un APK signé par un autre', { packageDigest: 'ab'.repeat(32) }, 'unknown_application'],
    ['l’APK d’essai', { packageName: 'app.panel.dashboard.debug' }, 'unknown_application'],
    ['une clé logicielle', { securityLevel: SecurityLevel.software }, 'software_key'],
    ['une clé importée', { hardware: { origin: 2 } }, 'imported_key'],
    ['un chargeur déverrouillé', { boot: { deviceLocked: false } }, 'unverified_boot'],
    [
      'un système modifié',
      { boot: { verifiedBootState: VerifiedBootState.selfSigned } },
      'unverified_boot',
    ],
  ])('refuse %s', async (_, traits, expected) => {
    expect((await attested(traits)).status).toBe(403);
    expect(await reason()).toBe(expected);
  });

  it('n’accepte une attestation qu’une fois, pour un défi en cours', async () => {
    const proof = await new FakePhone().attest(await challenge());
    expect((await fromApp(proof)).status).toBe(200);
    expect((await fromApp(proof)).status).toBe(403);
    expect((await fromApp(await new FakePhone().attest('invente'))).status).toBe(403);
    const late = await challenge();
    await env.DB.prepare('UPDATE app_challenges SET expires_at_ts = 1').run();
    expect((await fromApp(await new FakePhone().attest(late))).status).toBe(403);
    expect(await reason()).toBe('challenge');
    await cleanup(bindings);
    expect(await env.DB.prepare('SELECT 1 FROM app_challenges').first()).toBeNull();
  });

  it('refuse une racine inconnue, une chaîne falsifiée ou illisible', async () => {
    const [leaf] = (await new FakePhone().attest(await challenge())).split(',');
    const other = (await new FakePhone().attest('x')).split(',')[0];
    expect((await fromApp(`${leaf},${leaf}`)).status).toBe(403);
    expect((await fromApp(`${leaf},${other}`)).status).toBe(403);
    expect((await fromApp('pas,du base64 !')).status).toBe(403);
    expect((await fromApp(Array(9).fill(leaf).join(','))).status).toBe(403);
    const proof = await new FakePhone().attest(await challenge());
    SettingsService.setRootCertificates({ identifier: 'android-key', certificates: googleRoots });
    expect((await fromApp(proof)).status).toBe(403);
    expect(await reason()).toBe('unknown_root');
  });

  it('refuse un certificat dont la signature est fausse', async () => {
    const [leaf, root] = (await new FakePhone().attest(await challenge())).split(',');
    const bytes = Uint8Array.from(atob(leaf!), (ch) => ch.charCodeAt(0));
    bytes[bytes.length - 1]! ^= 1;
    const forged = btoa(String.fromCharCode(...bytes));
    expect((await fromApp(`${forged},${root}`)).status).toBe(403);
    expect(await reason()).not.toBe('challenge');
  });

  it('refuse une clé révoquée, mais pas si la liste est injoignable', async () => {
    revoked = { '1': { status: 'REVOKED' } };
    expect((await attested()).status).toBe(403);
    expect(await reason()).toBe('revoked');
    revoked = null;
    expect((await attested()).status).toBe(200);
    expect(await reason('client_check_unavailable')).toBe('revocation_list');
  });
});
