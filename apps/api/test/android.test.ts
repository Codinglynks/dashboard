import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AndroidManifest } from '@panel/shared';

const BASE = 'https://panel.test/api/app/android';
const APK = new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]);
const manifest: AndroidManifest = {
  channel: 'release',
  versionName: '1.2.0',
  versionCode: 42,
  size: APK.byteLength,
  sha256: 'a'.repeat(64),
  notes: 'Première version',
  publishedAt: '2026-12-01T10:00:00Z',
};
const bucket = () => env.ANDROID_RELEASES!;

beforeEach(async () => {
  await bucket().put('release.json', JSON.stringify(manifest));
  await bucket().put('release/42.apk', APK);
});

describe('/api/app/android', () => {
  it('sert le manifeste du canal, sans session', async () => {
    const res = await SELF.fetch(`${BASE}/release`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual(manifest);
  });

  it("sert l'APK tel quel, avec sa taille", async () => {
    const res = await SELF.fetch(`${BASE}/release/42.apk`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/vnd.android.package-archive');
    expect(res.headers.get('Content-Length')).toBe(String(APK.byteLength));
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(APK);
  });

  it('404 pour un canal vide ou inconnu, une version absente ou un autre fichier du bucket', async () => {
    for (const path of [
      'nightly',
      'beta',
      'release/41.apk',
      'beta/42.apk',
      'release/release.json',
      'release/..%2Frelease.json',
      'release/42.apk.json',
    ]) {
      const res = await SELF.fetch(`${BASE}/${path}`);
      expect(res.status, path).toBe(404);
      await res.body?.cancel();
    }
  });

  it('un manifeste invalide ne parvient pas à l’application', async () => {
    await bucket().put('release.json', JSON.stringify({ ...manifest, sha256: 'x' }));
    const res = await SELF.fetch(`${BASE}/release`);
    expect(res.status).toBe(500);
    await res.body?.cancel();
  });

  it('lecture seule', async () => {
    for (const method of ['PUT', 'POST', 'DELETE']) {
      const res = await SELF.fetch(`${BASE}/release`, { method });
      expect([403, 404], method).toContain(res.status);
      await res.body?.cancel();
    }
    expect(await (await bucket().get('release.json'))!.json()).toEqual(manifest);
  });

  it('limite les téléchargements par réseau', async () => {
    let status = 200;
    for (let i = 0; i < 31 && status === 200; i++) {
      const res = await SELF.fetch(`${BASE}/release/42.apk`, {
        headers: { 'CF-Connecting-IP': '203.0.113.9' },
      });
      status = res.status;
      await res.arrayBuffer();
    }
    expect(status).toBe(429);
  });
});
