/**
 * Crypto : uniquement WebCrypto.
 *  - Mots de passe : PBKDF2-SHA256, sel aléatoire. 100 000 itérations = maximum accepté par Workers.
 *  - Secrets utilisateur : AES-256-GCM, clé fournie par le secret Worker ENCRYPTION_KEY (base64, 32 octets).
 */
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

const keyCache = new Map<string, Promise<CryptoKey>>();

function getAesKey(secret: string): Promise<CryptoKey> {
  if (!secret || !secret.trim()) throw new Error('ENCRYPTION_KEY manquant');
  let p = keyCache.get(secret);
  if (!p) {
    const raw = b64ToBytes(secret.trim());
    if (raw.length !== 32) {
      throw new Error('ENCRYPTION_KEY doit être une clé de 32 octets encodée en base64');
    }
    p = crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ]);
    keyCache.set(secret, p);
  }
  return p;
}

/** Chiffre une valeur JSON : `v1.<iv b64url>.<ciphertext b64url>`. */
export async function encryptJson(secret: string, value: unknown): Promise<string> {
  const key = await getAesKey(secret);
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoder.encode(JSON.stringify(value)),
  );
  return `v1.${bytesToB64Url(iv)}.${bytesToB64Url(new Uint8Array(ct))}`;
}

export async function decryptJson<T>(secret: string, payload: string): Promise<T> {
  const [version, ivB64, ctB64] = payload.split('.');
  if (version !== 'v1' || !ivB64 || !ctB64) throw new Error('Format chiffré invalide');
  const key = await getAesKey(secret);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64UrlToBytes(ivB64) as BufferSource },
    key,
    b64UrlToBytes(ctB64) as BufferSource,
  );
  return JSON.parse(decoder.decode(pt)) as T;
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
