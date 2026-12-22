/**
 * Web Push avec WebCrypto seulement : chiffrement du contenu (RFC 8291, `aes128gcm` de la RFC 8188) et
 * identification du serveur (VAPID, RFC 8292). Le service push du navigateur ne peut pas lire le contenu.
 */
import type { PushSubscriptionInput } from '@panel/shared';
import { b64UrlToBytes, bytesToB64Url, randomBytes } from './crypto';

const encoder = new TextEncoder();
const EC = { name: 'ECDH', namedCurve: 'P-256' } as const;
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const RECORD_SIZE = 4096;
/** Un seul enregistrement : 16 octets d'étiquette AES-GCM et 1 de délimiteur. */
export const MAX_PAYLOAD_BYTES = RECORD_SIZE - 17;
const JWT_TTL_SEC = 12 * 3600;
const SEND_TIMEOUT_MS = 10_000;

export interface VapidKeys {
  /** Point P-256 non compressé, base64url. */
  publicKey: string;
  privateKey: JsonWebKey;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

async function rawPublicKey(key: CryptoKey): Promise<Uint8Array> {
  return new Uint8Array((await crypto.subtle.exportKey('raw', key)) as ArrayBuffer);
}

async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify'])) as CryptoKeyPair;
  return {
    publicKey: bytesToB64Url(await rawPublicKey(pair.publicKey)),
    privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey,
  };
}

/** En-tête `Authorization` : jeton signé, valable pour un seul service push. `subject` : adresse de l'instance. */
export async function vapidHeader(
  keys: VapidKeys,
  endpoint: string,
  subject: string,
): Promise<string> {
  const part = (value: unknown) => bytesToB64Url(encoder.encode(JSON.stringify(value)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + JWT_TTL_SEC,
    sub: subject,
  })}`;
  const key = await crypto.subtle.importKey('jwk', keys.privateKey, ECDSA, false, ['sign']);
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    encoder.encode(unsigned),
  );
  return `vapid t=${unsigned}.${bytesToB64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

/** Chiffre `payload` pour un navigateur. `test` : sel et clé éphémère imposés (exemple de la RFC 8291). */
export async function encryptPayload(
  payload: Uint8Array,
  keys: PushSubscriptionInput['keys'],
  test?: { salt: Uint8Array; serverKeys: CryptoKeyPair },
): Promise<Uint8Array> {
  if (payload.length > MAX_PAYLOAD_BYTES) throw new Error('Notification trop longue');
  const salt = test?.salt ?? randomBytes(16);
  const server =
    test?.serverKeys ??
    ((await crypto.subtle.generateKey(EC, true, ['deriveBits'])) as CryptoKeyPair);
  const clientPublic = b64UrlToBytes(keys.p256dh);
  const serverPublic = await rawPublicKey(server.publicKey);
  const clientKey = await crypto.subtle.importKey(
    'raw',
    clientPublic as BufferSource,
    EC,
    false,
    [],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      // Les types de Workers nomment ce champ `$public`.
      { name: 'ECDH', public: clientKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      server.privateKey,
      256,
    ),
  );
  const ikm = await hkdf(
    b64UrlToBytes(keys.auth),
    shared,
    concat(encoder.encode('WebPush: info\0'), clientPublic, serverPublic),
    32,
  );
  const contentKey = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', contentKey as BufferSource, 'AES-GCM', false, [
    'encrypt',
  ]);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce as BufferSource },
    aes,
    // 0x02 : dernier (et seul) enregistrement.
    concat(payload, new Uint8Array([2])) as BufferSource,
  );
  const header = new Uint8Array(21);
  header.set(salt);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = serverPublic.length;
  return concat(header, serverPublic, new Uint8Array(encrypted));
}

/** Envoie une notification ; renvoie le statut HTTP du service push (0 : injoignable). */
export async function sendWebPush(
  vapid: VapidKeys,
  subscription: PushSubscriptionInput,
  payload: string,
  opts: { ttlSec: number; subject: string },
): Promise<number> {
  const body = await encryptPayload(encoder.encode(payload), subscription.keys);
  const authorization = await vapidHeader(vapid, subscription.endpoint, opts.subject);
  try {
    const res = await fetch(subscription.endpoint, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(opts.ttlSec),
        // Affichée aussitôt, même quand Android a mis le téléphone en veille.
        Urgency: 'high',
      },
      body: body as BodyInit,
      redirect: 'manual',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    await res.body?.cancel();
    return res.status;
  } catch {
    return 0;
  }
}
