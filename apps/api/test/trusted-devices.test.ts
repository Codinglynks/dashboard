import { env } from 'cloudflare:test';
import { SecurityLevel, VerifiedBootState } from '@peculiar/asn1-android';
import { ANDROID_CERT_SHA256 } from '@panel/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsService } from '@simplewebauthn/server';
import { currentStep, totpAt } from '../src/lib/totp';
import { createInvitation } from '../src/services/invitations';
import { ANDROID_ORIGIN } from '../src/services/trusted-devices';
import { verifyDeviceRegistration } from '../src/services/webauthn';
import {
  ADMIN_TOTP_SECRET,
  bootstrapRawAdmin,
  Client,
  ORIGIN,
  PASSWORD,
  registerUser,
  resetDb,
  secureAdmin,
  userIdOf,
} from './helpers';
import {
  FakePhone,
  patchLevel,
  trustTestAuthority,
  type KeyTraits,
  type SignTraits,
} from './authenticator';
import { installFetchMock, json } from './mocks';
import pixels from './pixel-attestations.json';

const googleRoots = SettingsService.getRootCertificates({ identifier: 'android-key' });
let revoked: Record<string, unknown> | null = {};
let mock: ReturnType<typeof installFetchMock>;

beforeEach(async () => {
  await resetDb();
  await trustTestAuthority();
  revoked = {};
  mock = installFetchMock((call) =>
    call.url.hostname === 'android.googleapis.com'
      ? revoked
        ? json({ entries: revoked })
        : new Response('', { status: 500 })
      : undefined,
  );
});
afterEach(() => {
  mock.restore();
  vi.useRealTimers();
});

const DEVICES = '/api/account/trusted-devices';
const sessionUser = async (c: Client) => (await c.get('/api/auth/session')).body.user;

/** Code TOTP jamais servi dans le test : le pas déjà consommé est oublié. */
async function freshCode(): Promise<string> {
  await secureAdmin('admin', { unlock: false });
  return totpAt(ADMIN_TOTP_SECRET, currentStep());
}

async function lockedAdmin(): Promise<Client> {
  const c = await bootstrapRawAdmin('admin');
  await secureAdmin('admin', { unlock: false });
  return c;
}

async function add(c: Client, phone: FakePhone, traits: KeyTraits & SignTraits = {}) {
  const options = await c.post(`${DEVICES}/options`, { code: await freshCode() });
  expect(options.status).toBe(200);
  const credential = await phone.create(options.body, traits);
  return c.post(DEVICES, { name: 'Pixel 8a', credential });
}

async function trusted(c: Client): Promise<{ phone: FakePhone; id: string }> {
  const phone = new FakePhone();
  const res = await add(c, phone);
  expect(res.status).toBe(201);
  return { phone, id: res.body.device.id };
}

async function unlock(c: Client, phone: FakePhone, traits: SignTraits = {}) {
  const options = await c.post('/api/admin/unlock/device/options');
  expect(options.status).toBe(200);
  return c.post('/api/admin/unlock/device', { credential: await phone.get(options.body, traits) });
}

describe('ajout d’un appareil de confiance', () => {
  it('demande un code TOTP valide, à usage unique', async () => {
    const admin = await lockedAdmin();
    expect((await admin.post(`${DEVICES}/options`)).status).toBe(400);
    const bad = await admin.post(`${DEVICES}/options`, { code: '000000' });
    expect(bad.body.error.code).toBe('invalid_totp');
    const code = await freshCode();
    expect((await admin.post(`${DEVICES}/options`, { code })).status).toBe(200);
    expect((await admin.post(`${DEVICES}/options`, { code })).body.error.code).toBe('totp_reused');
  });

  it('demande une clé propre à l’appareil, vérifiée et attestée', async () => {
    const admin = await lockedAdmin();
    const { body } = await admin.post(`${DEVICES}/options`, { code: await freshCode() });
    expect(body).toMatchObject({
      rp: { id: 'panel.test' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'discouraged',
        requireResidentKey: false,
        userVerification: 'required',
      },
      attestation: 'direct',
    });
  });

  it('ajoute un téléphone Android, depuis le site ou l’application, et le montre', async () => {
    const admin = await lockedAdmin();
    expect((await sessionUser(admin)).hasTrustedDevice).toBe(false);
    await trusted(admin);
    expect((await add(admin, new FakePhone(), { origin: ANDROID_ORIGIN })).status).toBe(201);
    const { devices } = (await admin.get(DEVICES)).body;
    expect(devices).toHaveLength(2);
    expect(Object.keys(devices[0]).sort()).toEqual(['createdAt', 'id', 'lastUsedAt', 'name']);
    expect((await sessionUser(admin)).hasTrustedDevice).toBe(true);
    // Ajouter un appareil n'ouvre pas le panel Admin.
    expect((await admin.get('/api/admin/users')).body.error.code).toBe('admin_locked');
  });

  const refused: [string, KeyTraits & SignTraits, string | RegExp][] = [
    ['une clé synchronisable', { flags: 0x0d }, 'synced'],
    ['une clé déjà synchronisée', { flags: 0x1d }, 'synced'],
    ['un gestionnaire de mots de passe', { format: 'none' }, 'format_none'],
    ['une clé logicielle', { securityLevel: SecurityLevel.software }, 'software_key'],
    ['une clé importée', { hardware: { origin: 2 } }, 'imported_key'],
    [
      'une clé sans empreinte ni code',
      { hardware: { noAuthRequired: null } },
      'no_user_verification',
    ],
    [
      'une clé sans type d’authentification',
      { hardware: { userAuthType: undefined } },
      'no_user_verification',
    ],
    [
      'une clé utilisable longtemps après l’empreinte',
      { hardware: { authTimeout: 3600 } },
      'no_user_verification',
    ],
    [
      'un téléphone déverrouillé (bootloader)',
      { boot: { deviceLocked: false } },
      'unverified_boot',
    ],
    [
      'un système modifié',
      { boot: { verifiedBootState: VerifiedBootState.selfSigned } },
      'unverified_boot',
    ],
    ['une clé créée par une autre application', { packageName: 'com.evil' }, 'unknown_application'],
    [
      'une application qui usurpe Google Play',
      { packageDigest: 'ab'.repeat(32) },
      'unknown_application',
    ],
    ['un utilisateur non vérifié', { flags: 0x01 }, /verification/i],
    ['un autre site', { origin: 'https://evil.test' }, /origin/i],
    ['une application non signée par Panel', { origin: 'android:apk-key-hash:AAAA' }, /origin/i],
    ['un autre domaine', { rpId: 'evil.test' }, /RP ID/i],
    ['un défi inventé', { challenge: 'A'.repeat(43) }, /challenge/i],
    ['une signature prévue pour l’ouverture', { type: 'webauthn.get' }, /type/i],
  ];
  it.each(refused)('refuse %s', async (_, traits, reason) => {
    const admin = await lockedAdmin();
    const res = await add(admin, new FakePhone(), traits);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('device_refused');
    const log = await env.DB.prepare(
      "SELECT detail FROM logs WHERE event = 'trusted_device_refused'",
    ).first<{ detail: string }>();
    expect(JSON.parse(log!.detail).reason).toMatch(reason);
    expect((await admin.get(DEVICES)).body.devices).toEqual([]);
  });

  it.each([
    ['du système trop anciens', { osPatchLevel: patchLevel(13) }, /^osPatchLevel_\d{6}$/],
    [
      'du fabricant trop anciens',
      { vendorPatchLevel: patchLevel(13) * 100 + 5 },
      /^vendorPatchLevel_\d{8}$/,
    ],
    ['du système inconnus', { osPatchLevel: undefined }, /^osPatchLevel_0$/],
  ])('refuse des correctifs %s, et invite à mettre à jour', async (_, hardware, reason) => {
    const admin = await lockedAdmin();
    const res = await add(admin, new FakePhone(), { hardware });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('device_outdated');
    expect(res.body.error.message).toMatch(/mettez Android à jour/);
    const log = await env.DB.prepare(
      "SELECT detail FROM logs WHERE event = 'trusted_device_refused'",
    ).first<{ detail: string }>();
    expect(JSON.parse(log!.detail).reason).toMatch(reason);
    expect((await admin.get(DEVICES)).body.devices).toEqual([]);
  });

  it('accepte des correctifs d’un an, et un téléphone qui n’indique pas ceux du fabricant', async () => {
    const hardware = { osPatchLevel: patchLevel(12), vendorPatchLevel: undefined };
    expect((await add(await lockedAdmin(), new FakePhone(), { hardware })).status).toBe(201);
  });

  it('refuse une racine inconnue', async () => {
    SettingsService.setRootCertificates({ identifier: 'android-key', certificates: googleRoots });
    expect((await add(await lockedAdmin(), new FakePhone())).body.error.code).toBe(
      'device_refused',
    );
  });

  it('refuse un certificat révoqué, et tout ajout sans liste de révocation', async () => {
    const admin = await lockedAdmin();
    revoked = { beef: { status: 'REVOKED' } };
    const hex = await add(admin, new FakePhone(), { serialNumber: 'beef' });
    expect(hex.body.error.code).toBe('device_refused');
    revoked = { [String(0x1234)]: { status: 'REVOKED' } };
    const decimal = await add(admin, new FakePhone(), { serialNumber: '1234' });
    expect(decimal.body.error.code).toBe('device_refused');
    revoked = null;
    const down = await add(admin, new FakePhone());
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('attestation_unavailable');
    expect((await admin.get(DEVICES)).body.devices).toEqual([]);
  });

  it('n’accepte un défi qu’une fois, dans sa session, avant son expiration', async () => {
    const admin = await lockedAdmin();
    const other = new Client('198.51.100.60');
    await other.post('/api/auth/login', { username: 'admin', password: PASSWORD });
    const options = async () =>
      (await admin.post(`${DEVICES}/options`, { code: await freshCode() })).body;
    const send = async (c: Client, credential: unknown) =>
      (await c.post(DEVICES, { name: 'Pixel', credential })).status;

    const phone = new FakePhone();
    const first = await phone.create(await options());
    expect(await send(other, first)).toBe(400);
    expect(await send(admin, first)).toBe(201);
    expect(await send(admin, first)).toBe(400);

    const late = await new FakePhone().create(await options());
    await env.DB.prepare('UPDATE trusted_device_challenges SET expires_at_ts = 0').run();
    expect(await send(admin, late)).toBe(400);
  });

  it('est réservé aux administrateurs et limité à dix appareils', async () => {
    const admin = await lockedAdmin();
    const bob = await registerUser('bob', '198.51.100.61');
    expect((await bob.get(DEVICES)).status).toBe(403);
    expect((await bob.post(`${DEVICES}/options`, { code: '123456' })).status).toBe(403);
    expect((await bob.del(`${DEVICES}/x`)).status).toBe(403);

    const id = await userIdOf('admin');
    for (let i = 0; i < 10; i++) {
      await env.DB.prepare(
        `INSERT INTO trusted_devices (id, user_id, rp_id, credential_id, public_key, name, created_at)
         VALUES (?, ?, 'panel.test', ?, 'k', 'n', '2026-01-01')`,
      )
        .bind(`d${i}`, id, `c${i}`)
        .run();
    }
    const res = await admin.post(`${DEVICES}/options`, { code: await freshCode() });
    expect(res.body.error.code).toBe('too_many_devices');
  });
});

describe('ouverture du panel Admin', () => {
  it('s’ouvre sans code, pour cette session, et se referme en quittant', async () => {
    const admin = await lockedAdmin();
    const { phone, id } = await trusted(admin);
    const other = new Client('198.51.100.62');
    await other.post('/api/auth/login', { username: 'admin', password: PASSWORD });

    const res = await unlock(admin, phone);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, adminUnlockSeconds: 900, deviceId: id });
    expect(await sessionUser(admin)).toMatchObject({ adminUnlockedByDevice: true });
    expect((await admin.get('/api/admin/users')).status).toBe(200);
    expect((await other.get('/api/admin/users')).body.error.code).toBe('admin_locked');
    const { entries } = (await admin.get('/api/admin/audit')).body;
    expect(entries.some((e: any) => e.action === 'admin_unlocked')).toBe(true);
    expect((await admin.get(DEVICES)).body.devices[0].lastUsedAt).not.toBeNull();

    expect((await admin.post('/api/admin/lock')).status).toBe(200);
    expect((await admin.get('/api/admin/users')).body.error.code).toBe('admin_locked');
    expect(await sessionUser(admin)).toMatchObject({
      adminUnlockSeconds: 0,
      adminUnlockedByDevice: false,
    });
  });

  it('accepte l’application Android de Panel', async () => {
    const admin = await lockedAdmin();
    const { phone } = await trusted(admin);
    expect((await unlock(admin, phone, { origin: ANDROID_ORIGIN })).status).toBe(200);
  });

  it('exige l’empreinte ou le code à chaque ouverture, et une réponse neuve', async () => {
    const admin = await lockedAdmin();
    const { phone } = await trusted(admin);
    expect((await unlock(admin, phone, { flags: 0x01 })).body.error.code).toBe(
      'device_check_failed',
    );
    const options = (await admin.post('/api/admin/unlock/device/options')).body;
    const credential = await phone.get(options);
    expect((await admin.post('/api/admin/unlock/device', { credential })).status).toBe(200);
    await admin.post('/api/admin/lock');
    expect((await admin.post('/api/admin/unlock/device', { credential })).status).toBe(400);
    expect((await admin.get('/api/admin/users')).body.error.code).toBe('admin_locked');
  });

  it('refuse une autre clé, un autre site, une clé devenue synchronisée ou un clone', async () => {
    const admin = await lockedAdmin();
    const { phone } = await trusted(admin);
    const stranger = new FakePhone();
    await add(admin, stranger);
    stranger.id = phone.id;
    expect((await unlock(admin, stranger)).status).toBe(400);
    expect((await unlock(admin, phone, { origin: 'https://evil.test' })).status).toBe(400);
    expect((await unlock(admin, phone, { rpId: 'evil.test' })).status).toBe(400);
    expect((await unlock(admin, phone, { flags: 0x1d })).status).toBe(400);
    phone.counter = 5;
    expect((await unlock(admin, phone)).status).toBe(200);
    phone.counter = 4;
    expect((await unlock(admin, phone)).status).toBe(400);
  });

  it('n’accepte pas l’appareil d’un autre compte, ni un défi d’ajout', async () => {
    const admin = await lockedAdmin();
    const { phone, id } = await trusted(admin);
    const create = (await admin.post(`${DEVICES}/options`, { code: await freshCode() })).body;
    const crossed = await phone.get({
      rpId: 'panel.test',
      challenge: create.challenge,
      timeout: 1,
      allowCredentials: [],
      userVerification: 'required',
    });
    expect((await admin.post('/api/admin/unlock/device', { credential: crossed })).status).toBe(
      400,
    );

    const bob = await registerUser('bob', '198.51.100.63');
    await env.DB.prepare("UPDATE users SET role = 'admin' WHERE id = ?")
      .bind(await userIdOf('bob'))
      .run();
    await secureAdmin('bob', { unlock: false });
    const options = await bob.post('/api/admin/unlock/device/options', { deviceId: id });
    expect(options.body.error.code).toBe('device_not_trusted');
    const credential = await phone.get({ ...create, rpId: 'panel.test' });
    expect((await bob.post('/api/admin/unlock/device', { credential })).status).toBe(404);
  });

  it('laisse toujours le code TOTP ouvrir le panel', async () => {
    const admin = await lockedAdmin();
    await trusted(admin);
    expect((await admin.post('/api/admin/unlock', { code: await freshCode() })).status).toBe(200);
    expect(await sessionUser(admin)).toMatchObject({ adminUnlockedByDevice: false });
  });
});

describe('retrait', () => {
  it('referme le panel ouvert par cet appareil, qui ne peut plus l’ouvrir', async () => {
    const admin = await lockedAdmin();
    const { phone, id } = await trusted(admin);
    const options = (await admin.post('/api/admin/unlock/device/options')).body;
    await unlock(admin, phone);
    expect((await admin.del(`${DEVICES}/${id}`)).status).toBe(200);
    expect((await admin.get('/api/admin/users')).body.error.code).toBe('admin_locked');
    const credential = await phone.get(options);
    expect((await admin.post('/api/admin/unlock/device', { credential })).status).toBe(404);
    expect((await admin.del(`${DEVICES}/${id}`)).status).toBe(404);
  });

  it('redemande le mot de passe si la connexion n’est pas récente', async () => {
    const admin = await lockedAdmin();
    const { id } = await trusted(admin);
    await env.DB.prepare('UPDATE sessions SET created_at_ts = created_at_ts - 3600').run();
    expect((await admin.del(`${DEVICES}/${id}`)).body.error.code).toBe(
      'password_confirmation_required',
    );
  });

  it('suit la double authentification : désactivée ou réinitialisée, plus aucun appareil', async () => {
    const count = async () =>
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM trusted_devices').first<{ n: number }>())!.n;
    const admin = await lockedAdmin();
    await trusted(admin);
    const disable = await admin.post('/api/account/totp/disable', {
      password: PASSWORD,
      code: await freshCode(),
    });
    expect(disable.status).toBe(200);
    expect(await count()).toBe(0);

    await freshCode();
    await trusted(admin);
    const inv = await createInvitation(env, {
      kind: 'reset',
      createdBy: null,
      targetUserId: await userIdOf('admin'),
    });
    const reset = await new Client('198.51.100.64').post('/api/auth/reset-password', {
      token: inv.token,
      password: PASSWORD,
    });
    expect(reset.status).toBe(200);
    expect(await count()).toBe(0);
  });
});

describe('attestations réelles d’un Pixel', () => {
  it.each(['pixel2025', 'pixel2026'] as const)('accepte %s', async (name) => {
    const { rpId, origin, at, credential } = pixels[name];
    SettingsService.setRootCertificates({ identifier: 'android-key', certificates: googleRoots });
    vi.useFakeTimers({ now: new Date(at), toFake: ['Date'] });
    const verify = (origins: string[]) =>
      verifyDeviceRegistration(
        { ...credential, type: 'public-key' },
        { rpId, origins, consumeChallenge: async () => true },
      );
    const key = await verify([origin]);
    expect(key.credentialId).toBe(credential.id);
    await expect(verify([ORIGIN])).rejects.toThrow(/origin/i);
  });

  it('l’origine de l’application vient du certificat de l’APK publié', () => {
    expect(ANDROID_CERT_SHA256).toMatch(/^[0-9a-f]{64}$/);
    expect(ANDROID_ORIGIN).toBe('android:apk-key-hash:hvSGbVXZIdsn7EJam97o_w2DaAYdWVFf4G80ZHnOuYE');
  });
});
