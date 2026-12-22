/**
 * Crypto : uniquement WebCrypto.
 *  - Mots de passe : PBKDF2-SHA256, sel aléatoire. 100 000 itérations = maximum accepté par Workers.
 *  - Secrets utilisateur : AES-256-GCM, clé fournie par le secret Worker ENCRYPTION_KEY (base64, 32 octets).
 */
import type { Bindings } from '../env';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const PBKDF2_ITERATIONS = 100_000;

export function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64Url(bytes: Uint8Array): string {
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64UrlToBytes(s: string): Uint8Array {
  const padded = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return b64ToBytes(padded);
}

export function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

/** Jeton aléatoire URL-safe (256 bits par défaut). */
export function randomToken(bytes = 32): string {
  return bytesToB64Url(randomBytes(bytes));
}

export function randomId(): string {
  return crypto.randomUUID();
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === 'string' ? encoder.encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqual(a: string, b: string): boolean {
  const ea = encoder.encode(a);
  const eb = encoder.encode(b);
  let diff = ea.length ^ eb.length;
  const len = Math.max(ea.length, eb.length);
  for (let i = 0; i < len; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

async function pbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number,
  bits = 256,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    bits,
  );
  return new Uint8Array(derived);
}

/** Format : pbkdf2-sha256$<itérations>$<sel b64>$<hash b64> */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${bytesToB64(salt)}$${bytesToB64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iterStr, saltB64, hashB64] = stored.split('$');
  if (scheme !== 'pbkdf2-sha256' || !iterStr || !saltB64 || !hashB64) return false;
  const iterations = Number(iterStr);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS) {
    return false;
  }
  const expected = b64ToBytes(hashB64);
  const actual = await pbkdf2(password, b64ToBytes(saltB64), iterations, expected.length * 8);
  return timingSafeEqual(bytesToB64(actual), bytesToB64(expected));
}

let dummyHashPromise: Promise<string> | undefined;
/** Hash factice : égalise le temps de réponse quand l'identifiant n'existe pas. */
export function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword('dummy-password-for-timing-equalization');
  return dummyHashPromise;
}

/** Clé de chiffrement en cours, et l'ancienne le temps d'un changement de clé (voir services/reencrypt.ts). */
export type EncryptionKeys = Pick<Bindings, 'ENCRYPTION_KEY' | 'ENCRYPTION_KEY_PREVIOUS'>;

interface AesKey {
  /** Début de l'empreinte de la clé : dit avec quelle clé une valeur a été chiffrée. */
  id: string;
  key: CryptoKey;
}

const keyCache = new Map<string, Promise<AesKey>>();

async function importAesKey(secret: string): Promise<AesKey> {
  const raw = b64ToBytes(secret.trim());
  if (raw.length !== 32) {
    throw new Error('ENCRYPTION_KEY doit être une clé de 32 octets encodée en base64');
  }
  const key = await crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
  return { id: (await sha256Hex(raw)).slice(0, 8), key };
}

function getAesKey(secret: string | undefined): Promise<AesKey> {
  if (!secret?.trim()) throw new Error('ENCRYPTION_KEY manquant');
  let p = keyCache.get(secret);
  if (!p) {
    p = importAesKey(secret);
    keyCache.set(secret, p);
  }
  return p;
}

/** Début des valeurs chiffrées avec la clé en cours : les autres sont à rechiffrer. */
export async function currentKeyPrefix(keys: EncryptionKeys): Promise<string> {
  return `v2.${(await getAesKey(keys.ENCRYPTION_KEY)).id}.`;
}

/**
 * Chiffre une valeur JSON : `v2.<clé>.<iv b64url>.<ciphertext b64url>`. `context` (type de donnée et
 * propriétaire) est authentifié avec elle : recopiée sur un autre compte, la valeur devient illisible.
 */
export async function encryptJson(
  keys: EncryptionKeys,
  context: string,
  value: unknown,
): Promise<string> {
  const { id, key } = await getAesKey(keys.ENCRYPTION_KEY);
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: encoder.encode(context) },
    key,
    encoder.encode(JSON.stringify(value)),
  );
  return `v2.${id}.${bytesToB64Url(iv)}.${bytesToB64Url(new Uint8Array(ct))}`;
}

async function decryptWith<T>(
  key: CryptoKey,
  ivB64: string,
  ctB64: string,
  context?: string,
): Promise<T> {
  const pt = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: b64UrlToBytes(ivB64) as BufferSource,
      ...(context === undefined ? {} : { additionalData: encoder.encode(context) }),
    },
    key,
    b64UrlToBytes(ctB64) as BufferSource,
  );
  return JSON.parse(decoder.decode(pt)) as T;
}

export async function decryptJson<T>(
  keys: EncryptionKeys,
  context: string,
  payload: string,
): Promise<T> {
  const current = await getAesKey(keys.ENCRYPTION_KEY);
  const previous = keys.ENCRYPTION_KEY_PREVIOUS?.trim()
    ? await getAesKey(keys.ENCRYPTION_KEY_PREVIOUS)
    : null;
  const parts = payload.split('.');
  if (parts[0] === 'v2' && parts.length === 4) {
    const [, id, iv, ct] = parts as [string, string, string, string];
    const used = [current, previous].find((k) => k?.id === id);
    if (!used) throw new Error('Clé de chiffrement inconnue');
    return await decryptWith<T>(used.key, iv, ct, context);
  }
  // Ancien format, sans contexte ni clé : rechiffré peu à peu (services/reencrypt.ts).
  const [version, iv, ct] = parts;
  if (version !== 'v1' || !iv || !ct) throw new Error('Format chiffré invalide');
  try {
    return await decryptWith<T>(current.key, iv, ct);
  } catch (err) {
    if (!previous) throw err;
    return await decryptWith<T>(previous.key, iv, ct);
  }
}

export async function hmacSha1(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey(
    'raw',
    key as BufferSource,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data as BufferSource));
}
