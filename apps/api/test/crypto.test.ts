import { describe, expect, it } from 'vitest';
import {
  decryptJson,
  encryptJson,
  hashPassword,
  PBKDF2_ITERATIONS,
  verifyPassword,
} from '../src/lib/crypto';
import { base32Decode, base32Encode, totpAt, verifyTotp } from '../src/lib/totp';
import { sanitize } from '../src/lib/logger';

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

describe('AES-GCM', () => {
  it('chiffre et déchiffre, IV différent à chaque fois', async () => {
    const v = { token: 'abc', n: 1 };
    const c1 = await encryptJson(KEY, v);
    const c2 = await encryptJson(KEY, v);
    expect(c1).not.toBe(c2);
    expect(c1).not.toContain('abc');
    expect(await decryptJson(KEY, c1)).toEqual(v);
  });
  it('détecte la falsification', async () => {
    const c = await encryptJson(KEY, { a: 1 });
    const parts = c.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]!.slice(0, -2)}AA`;
    await expect(decryptJson(KEY, tampered)).rejects.toThrow();
  });
  it('refuse une mauvaise clé', async () => {
    const c = await encryptJson(KEY, { a: 1 });
    const other = btoa('x'.repeat(32));
    await expect(decryptJson(other, c)).rejects.toThrow();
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
