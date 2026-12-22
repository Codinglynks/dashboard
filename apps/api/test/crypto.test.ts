import { describe, expect, it } from 'vitest';
import {
  b64ToBytes,
  bytesToB64Url,
  decryptJson,
  encryptJson,
  hashPassword,
  PBKDF2_ITERATIONS,
  randomBytes,
  verifyPassword,
} from '../src/lib/crypto';
import { base32Decode, base32Encode, totpAt, verifyTotp } from '../src/lib/totp';
import { sanitize } from '../src/lib/logger';
import { assertPasswordAllowed } from '../src/lib/password-policy';

const KEY = 'dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktMTIzNDU=';

describe('mots de passe PBKDF2', () => {
  it('hache avec sel aléatoire et vérifie', async () => {
    const a = await hashPassword('secret-pass-123');
    const b = await hashPassword('secret-pass-123');
    expect(a).not.toBe(b);
    expect(a.startsWith(`pbkdf2-sha256$${PBKDF2_ITERATIONS}$`)).toBe(true);
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(100_000);
    expect(await verifyPassword('secret-pass-123', a)).toBe(true);
    expect(await verifyPassword('autre', a)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
});

/** Valeur au format d'avant la liaison au compte (`v1`, sans contexte). */
async function encryptV1(secret: string, value: unknown): Promise<string> {
  const key = await crypto.subtle.importKey('raw', b64ToBytes(secret), 'AES-GCM', false, [
    'encrypt',
  ]);
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return `v1.${bytesToB64Url(iv)}.${bytesToB64Url(new Uint8Array(ct))}`;
}

describe('AES-GCM', () => {
  const keys = { ENCRYPTION_KEY: KEY };
  const newKey = btoa('n'.repeat(32));

  it('chiffre et déchiffre, IV différent à chaque fois', async () => {
    const v = { token: 'abc', n: 1 };
    const c1 = await encryptJson(keys, 'a', v);
    const c2 = await encryptJson(keys, 'a', v);
    expect(c1).not.toBe(c2);
    expect(c1).not.toContain('abc');
    expect(await decryptJson(keys, 'a', c1)).toEqual(v);
  });
  it('détecte la falsification', async () => {
    const parts = (await encryptJson(keys, 'a', { a: 1 })).split('.');
    const ct = parts.pop()!;
    // Premier caractère : le dernier peut ne porter que des bits ignorés par le base64.
    parts.push((ct[0] === 'A' ? 'B' : 'A') + ct.slice(1));
    await expect(decryptJson(keys, 'a', parts.join('.'))).rejects.toThrow();
  });
  it('refuse une mauvaise clé', async () => {
    const c = await encryptJson(keys, 'a', { a: 1 });
    await expect(decryptJson({ ENCRYPTION_KEY: newKey }, 'a', c)).rejects.toThrow();
  });
  it('refuse une valeur recopiée sur un autre compte', async () => {
    const c = await encryptJson(keys, 'identity:google:alice', { a: 1 });
    await expect(decryptJson(keys, 'identity:google:bob', c)).rejects.toThrow();
  });
  it('lit l’ancien format et, pendant un changement de clé, l’ancienne clé', async () => {
    const both = { ENCRYPTION_KEY: newKey, ENCRYPTION_KEY_PREVIOUS: KEY };
    const v1 = await encryptV1(KEY, { a: 1 });
    expect(await decryptJson(keys, 'a', v1)).toEqual({ a: 1 });
    expect(await decryptJson(both, 'a', v1)).toEqual({ a: 1 });
    expect(await decryptJson(both, 'a', await encryptJson(keys, 'a', { a: 2 }))).toEqual({ a: 2 });
    const next = await encryptJson(both, 'a', { a: 3 });
    expect(await decryptJson({ ENCRYPTION_KEY: newKey }, 'a', next)).toEqual({ a: 3 });
  });
});

describe('mots de passe trop courants', () => {
  it.each([
    'password',
    'AZERTYUIOP',
    'motdepasse',
    '12345678',
    '87654321',
    'aaaaaaaa',
    'Soleil2024!',
  ])('refuse %s', async (p) => {
    await expect(assertPasswordAllowed(p)).rejects.toMatchObject({ code: 'weak_password' });
  });
  it('refuse le nom d’utilisateur, accepte un mot de passe original', async () => {
    await expect(assertPasswordAllowed('jeanne.dupond', 'jeanne.dupond')).rejects.toThrow();
    await expect(assertPasswordAllowed('jdupond2024', 'jdupond')).rejects.toThrow();
    await assertPasswordAllowed('correct-horse-battery', 'jdupond');
    await assertPasswordAllowed('vG7#kq2p', 'jdupond');
  });
});

describe('TOTP', () => {
  const secret = base32Encode(new TextEncoder().encode('12345678901234567890'));
  it('respecte le vecteur de test RFC 6238 (t=59 s)', async () => {
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(await totpAt(secret, 1)).toBe('287082');
    expect(base32Decode(secret).length).toBe(20);
  });
  it('accepte ±1 pas et refuse le rejeu', async () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30000);
    const code = await totpAt(secret, step);
    expect(await verifyTotp(secret, code, { nowMs: now })).toBe(step);
    expect(await verifyTotp(secret, code, { nowMs: now, lastStep: step })).toBeNull();
    const prev = await totpAt(secret, step - 1);
    expect(await verifyTotp(secret, prev, { nowMs: now })).toBe(step - 1);
    const old = await totpAt(secret, step - 3);
    expect(await verifyTotp(secret, old, { nowMs: now })).toBeNull();
  });
});

describe('sanitize (logs)', () => {
  it('masque les secrets', () => {
    const out = sanitize({
      password: 'x',
      refreshToken: 'y',
      qcmAnswer: 'z',
      subject: 'Objet du mail',
      reason: 'ok',
      nested: { access_token: 'abc', status: 200 },
    }) as Record<string, any>;
    expect(out.password).toBe('[masqué]');
    expect(out.refreshToken).toBe('[masqué]');
    expect(out.qcmAnswer).toBe('[masqué]');
    expect(out.subject).toBe('[masqué]');
    expect(out.nested.access_token).toBe('[masqué]');
    expect(out.reason).toBe('ok');
    expect(out.nested.status).toBe(200);
  });
});
