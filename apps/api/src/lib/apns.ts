/**
 * Apple Push Notification service, pour l'application iOS. Le contenu est déjà chiffré pour l'appareil
 * (lib/webpush.ts) : Apple l'achemine sans pouvoir le lire.
 */
import type { Bindings } from '../env';
import { b64UrlToBytes, bytesToB64Url, decryptJson, encryptJson } from './crypto';
import { nowIso, nowSec } from './http';

const TOKEN_ROW = 'apns_token';
const TOKEN_CONTEXT = 'push-apns-token';
/** Apple refuse un jeton de plus d'une heure, et plus d'un nouveau jeton toutes les 20 minutes. */
const TOKEN_TTL_SEC = 45 * 60;
const TIMEOUT_MS = 10_000;

interface ApnsKey {
  teamId: string;
  keyId: string;
  /** Identifiant de l'application (« bundle ID »). */
  topic: string;
  /** Contenu du fichier .p8. */
  privateKey: string;
}

/** Clé d'envoi (secret `APNS_KEY`) ; null si elle est absente ou illisible. */
export function apnsKey(env: Bindings): ApnsKey | null {
  try {
    const key = JSON.parse(env.APNS_KEY ?? '') as Partial<ApnsKey> | null;
    return key?.teamId && key.keyId && key.topic && key.privateKey ? (key as ApnsKey) : null;
  } catch {
    return null;
  }
}

async function signedToken(key: ApnsKey): Promise<string> {
  const part = (value: unknown) => bytesToB64Url(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = `${part({ alg: 'ES256', kid: key.keyId })}.${part({ iss: key.teamId, iat: nowSec() })}`;
  const pem = key.privateKey.replace(/-----[^-]+-----|\s/g, '');
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    b64UrlToBytes(pem) as BufferSource,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${bytesToB64Url(new Uint8Array(signature))}`;
}

/** Jeton d'envoi, gardé chiffré : le même pour tous les comptes et tous les passages du cron. */
export async function apnsToken(env: Bindings, key: ApnsKey): Promise<string> {
  const owner = `${key.teamId}:${key.keyId}`;
  const row = await env.DB.prepare('SELECT value FROM app_state WHERE key = ?')
    .bind(TOKEN_ROW)
    .first<{ value: string }>();
  const stored =
    row &&
    (await decryptJson<{ token: string; owner: string; expiresAt: number }>(
      env,
      TOKEN_CONTEXT,
      row.value,
    ).catch(() => null));
  if (stored && stored.owner === owner && stored.expiresAt > nowSec()) return stored.token;
  const token = await signedToken(key);
  const value = await encryptJson(env, TOKEN_CONTEXT, {
    token,
    owner,
    expiresAt: nowSec() + TOKEN_TTL_SEC,
  });
  await env.DB.prepare(
    `INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  )
    .bind(TOKEN_ROW, value, nowIso())
    .run();
  return token;
}

/** Envoie un contenu chiffré ; renvoie le statut HTTP, 410 si l'appareil n'existe plus. */
export async function sendApns(
  key: ApnsKey,
  token: string,
  device: { deviceToken: string; sandbox?: boolean },
  payload: Uint8Array,
  ttlSec: number,
): Promise<number> {
  const host = device.sandbox ? 'api.sandbox.push.apple.com' : 'api.push.apple.com';
  const res = await fetch(`https://${host}/3/device/${device.deviceToken}`, {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'apns-topic': key.topic,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-expiration': String(nowSec() + ttlSec),
    },
    body: JSON.stringify({
      aps: {
        // Texte neutre, affiché seulement si l'appareil ne peut pas déchiffrer le contenu.
        alert: { title: 'Panel', body: 'Nouvelle notification' },
        sound: 'default',
        'mutable-content': 1,
      },
      payload: bytesToB64Url(payload),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.ok) {
    await res.body?.cancel();
    return res.status;
  }
  const { reason } = (await res.json().catch(() => ({}))) as { reason?: string };
  return reason === 'BadDeviceToken' ? 410 : res.status;
}
