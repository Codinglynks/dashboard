import {
  ANDROID_CERT_SHA256,
  TRUSTED_DEVICES_MAX,
  type DeviceAssertion,
  type DeviceCreationOptions,
  type DeviceRegistration,
  type DeviceRequestOptions,
  type TrustedDevice,
} from '@panel/shared';
import type { Context } from 'hono';
import { bytesToB64Url, randomToken, sha256Hex } from '../lib/crypto';
import { conflict, HttpError, notFound, nowIso, nowSec } from '../lib/http';
import type { AppEnv } from '../types';
import type { ExpectedCredential } from './webauthn';

/** Appareils de confiance du panel Admin (WebAuthn). Les règles de sécurité des clés sont dans webauthn.ts. */

/** Le temps de lire la demande et de poser le doigt. */
const CHALLENGE_TTL_SEC = 180;
const TIMEOUT_MS = 120_000;
/** ECDSA P-256 avec SHA-256 : le seul algorithme demandé et accepté. */
export const ES256 = -7;

type Purpose = 'create' | 'unlock';

interface DeviceRow {
  id: string;
  user_id: string;
  rp_id: string;
  credential_id: string;
  public_key: string;
  counter: number;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

const toDto = (row: DeviceRow): TrustedDevice => ({
  id: row.id,
  name: row.name,
  createdAt: row.created_at,
  lastUsedAt: row.last_used_at,
});

const site = (c: Context<AppEnv>) => new URL(c.req.url);

function hexToBase64Url(hex: string): string {
  return bytesToB64Url(Uint8Array.from(hex.match(/../g) ?? [], (byte) => parseInt(byte, 16)));
}

/** Origine que le téléphone signe pour l'application : seulement l'APK signé avec la clé de Panel. */
export const ANDROID_ORIGIN = `android:apk-key-hash:${hexToBase64Url(ANDROID_CERT_SHA256)}`;

async function createChallenge(
  db: D1Database,
  sessionId: string,
  purpose: Purpose,
): Promise<string> {
  const challenge = randomToken(32);
  await db
    .prepare(
      `INSERT INTO trusted_device_challenges (challenge_hash, session_id, purpose, expires_at_ts)
       VALUES (?, ?, ?, ?)`,
    )
    .bind(await sha256Hex(challenge), sessionId, purpose, nowSec() + CHALLENGE_TTL_SEC)
    .run();
  return challenge;
}

/** Ce que la réponse doit contenir. Le défi n'est valable qu'une fois, pour cette session et cette opération. */
function expectedCredential(
  c: Context<AppEnv>,
  sessionId: string,
  purpose: Purpose,
): ExpectedCredential {
  return {
    rpId: site(c).hostname,
    origins: [site(c).origin, ANDROID_ORIGIN],
    consumeChallenge: async (challenge) => {
      const res = await c.env.DB.prepare(
        `DELETE FROM trusted_device_challenges
          WHERE challenge_hash = ? AND session_id = ? AND purpose = ? AND expires_at_ts > ?`,
      )
        .bind(await sha256Hex(challenge), sessionId, purpose, nowSec())
        .run();
      return res.meta.changes === 1;
    },
  };
}

async function listRows(db: D1Database, userId: string): Promise<DeviceRow[]> {
  const rows = await db
    .prepare('SELECT * FROM trusted_devices WHERE user_id = ? ORDER BY created_at')
    .bind(userId)
    .all<DeviceRow>();
  return rows.results;
}

export async function listTrustedDevices(db: D1Database, userId: string): Promise<TrustedDevice[]> {
  return (await listRows(db, userId)).map(toDto);
}

const tooMany = () =>
  conflict(
    `Vous avez déjà ${TRUSTED_DEVICES_MAX} appareils de confiance : retirez-en un d’abord.`,
    'too_many_devices',
  );

export async function assertRoomForDevice(db: D1Database, userId: string): Promise<void> {
  if ((await listRows(db, userId)).length >= TRUSTED_DEVICES_MAX) throw tooMany();
}

/** À appeler une fois le code TOTP vérifié : le défi rendu autorise l'ajout d'un seul appareil. */
export async function creationOptions(
  c: Context<AppEnv>,
  user: { id: string; displayName: string; sessionId: string },
): Promise<DeviceCreationOptions> {
  const rpId = site(c).hostname;
  const known = (await listRows(c.env.DB, user.id)).filter((d) => d.rp_id === rpId);
  return {
    rp: { id: rpId, name: 'Panel' },
    user: {
      id: bytesToB64Url(new TextEncoder().encode(user.id)),
      name: user.displayName,
      displayName: user.displayName,
    },
    challenge: await createChallenge(c.env.DB, user.sessionId, 'create'),
    pubKeyCredParams: [{ type: 'public-key', alg: ES256 }],
    timeout: TIMEOUT_MS,
    excludeCredentials: known.map((d) => ({ type: 'public-key', id: d.credential_id })),
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      // Sur Android, « discouraged » crée une clé propre au téléphone ; toute autre valeur, une clé synchronisée.
      residentKey: 'discouraged',
      requireResidentKey: false,
      userVerification: 'required',
    },
    attestation: 'direct',
    attestationFormats: ['android-key'],
  };
}

export async function addTrustedDevice(
  c: Context<AppEnv>,
  user: { id: string; sessionId: string },
  name: string,
  credential: DeviceRegistration,
): Promise<TrustedDevice> {
  const { DeviceOutdated, DeviceRefused, RevocationUnavailable, verifyDeviceRegistration } =
    await import('./webauthn');
  let key: Awaited<ReturnType<typeof verifyDeviceRegistration>>;
  try {
    key = await verifyDeviceRegistration(
      credential,
      expectedCredential(c, user.sessionId, 'create'),
    );
  } catch (err) {
    if (err instanceof RevocationUnavailable) {
      throw new HttpError(
        503,
        'attestation_unavailable',
        'La vérification de l’appareil auprès de Google a échoué. Réessayez dans un instant, avec un nouveau code.',
      );
    }
    if (err instanceof DeviceOutdated) {
      throw new DeviceError(
        'device_outdated',
        'Les correctifs de sécurité de cet appareil datent de plus d’un an : mettez Android à jour, puis réessayez.',
        err.reason,
      );
    }
    if (!(err instanceof DeviceRefused)) throw err;
    throw new DeviceError(
      'device_refused',
      'Cet appareil ne peut pas garantir que la clé reste sur lui : il n’a pas été ajouté.',
      err.reason,
    );
  }
  const row: DeviceRow = {
    id: crypto.randomUUID(),
    user_id: user.id,
    rp_id: site(c).hostname,
    credential_id: key.credentialId,
    public_key: key.publicKey,
    counter: key.counter,
    name,
    created_at: nowIso(),
    last_used_at: null,
  };
  // La limite est dans l'écriture elle-même : deux ajouts simultanés ne la dépassent pas.
  const res = await c.env.DB.prepare(
    `INSERT INTO trusted_devices (id, user_id, rp_id, credential_id, public_key, counter, name, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?
      WHERE (SELECT COUNT(*) FROM trusted_devices WHERE user_id = ?) < ?
     ON CONFLICT (credential_id) DO NOTHING`,
  )
    .bind(
      row.id,
      row.user_id,
      row.rp_id,
      row.credential_id,
      row.public_key,
      row.counter,
      row.name,
      row.created_at,
      user.id,
      TRUSTED_DEVICES_MAX,
    )
    .run();
  if (res.meta.changes !== 1) throw tooMany();
  return toDto(row);
}

const notTrusted = () =>
  notFound('Cet appareil n’est pas un appareil de confiance.', 'device_not_trusted');

export async function unlockOptions(
  c: Context<AppEnv>,
  user: { id: string; sessionId: string },
  deviceId?: string,
): Promise<DeviceRequestOptions> {
  const rpId = site(c).hostname;
  const devices = (await listRows(c.env.DB, user.id)).filter(
    (d) => d.rp_id === rpId && (deviceId === undefined || d.id === deviceId),
  );
  if (devices.length === 0) throw notTrusted();
  return {
    rpId,
    challenge: await createChallenge(c.env.DB, user.sessionId, 'unlock'),
    timeout: TIMEOUT_MS,
    allowCredentials: devices.map((d) => ({
      type: 'public-key',
      id: d.credential_id,
      transports: ['internal'],
    })),
    userVerification: 'required',
  };
}

/** Vérifie la signature d'un appareil du compte ; rend son identifiant. */
export async function verifyUnlock(
  c: Context<AppEnv>,
  user: { id: string; sessionId: string },
  credential: DeviceAssertion,
): Promise<string> {
  const device = await c.env.DB.prepare(
    'SELECT * FROM trusted_devices WHERE credential_id = ? AND user_id = ? AND rp_id = ?',
  )
    .bind(credential.id, user.id, site(c).hostname)
    .first<DeviceRow>();
  if (!device) throw notTrusted();
  const { DeviceRefused, verifyDeviceAssertion } = await import('./webauthn');
  let counter: number;
  try {
    counter = await verifyDeviceAssertion(
      credential,
      { credentialId: device.credential_id, publicKey: device.public_key, counter: device.counter },
      expectedCredential(c, user.sessionId, 'unlock'),
    );
  } catch (err) {
    if (!(err instanceof DeviceRefused)) throw err;
    throw new DeviceError(
      'device_check_failed',
      'L’appareil n’a pas pu être vérifié. Réessayez, ou utilisez votre code.',
      err.reason,
    );
  }
  await c.env.DB.prepare('UPDATE trusted_devices SET counter = ?, last_used_at = ? WHERE id = ?')
    .bind(counter, nowIso(), device.id)
    .run();
  return device.id;
}

/** Retire un appareil et referme aussitôt le panel Admin là où il l'avait ouvert. */
export async function removeTrustedDevice(
  db: D1Database,
  userId: string,
  deviceId: string,
): Promise<boolean> {
  const [removed] = await db.batch([
    db.prepare('DELETE FROM trusted_devices WHERE id = ? AND user_id = ?').bind(deviceId, userId),
    db
      .prepare(
        `UPDATE sessions SET admin_unlocked_until_ts = NULL, admin_unlock_device_id = NULL
          WHERE user_id = ? AND admin_unlock_device_id = ?`,
      )
      .bind(userId, deviceId),
  ]);
  return removed?.meta.changes === 1;
}

/** Double authentification retirée ou rôle perdu : les appareils ajoutés avec elle ne valent plus rien. */
export async function removeAllTrustedDevices(db: D1Database, userId: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM trusted_devices WHERE user_id = ?').bind(userId),
    // Un ajout commencé avec l'ancien code ne doit pas aboutir ensuite.
    db
      .prepare(
        `DELETE FROM trusted_device_challenges
          WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)`,
      )
      .bind(userId),
  ]);
}

/** Refus d'un appareil ; `reason` est réservé aux journaux. */
export class DeviceError extends HttpError {
  constructor(
    code: string,
    message: string,
    public reason: string,
  ) {
    super(400, code, message);
  }
}
