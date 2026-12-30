import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANDROID_CERT_SHA256, ANDROID_PACKAGE } from '@panel/shared';
import { toBase64url, toBytes } from '../src/panel/auth/trustedDevice';

describe('appareil de confiance', () => {
  it('assetlinks.json n’autorise que l’application publiée', () => {
    const links = JSON.parse(
      readFileSync(new URL('../public/.well-known/assetlinks.json', import.meta.url), 'utf8'),
    ) as {
      relation: string[];
      target: { package_name?: string; sha256_cert_fingerprints?: string[] };
    }[];
    // Google demande encore les deux relations pour partager une clé entre un site et une application.
    for (const { relation } of links) {
      expect(relation).toEqual([
        'delegate_permission/common.handle_all_urls',
        'delegate_permission/common.get_login_creds',
      ]);
    }
    const apps = links.filter(({ target }) => target.package_name);
    expect(apps).toHaveLength(1);
    expect(apps[0]?.target.package_name).toBe(ANDROID_PACKAGE);
    expect(apps[0]?.target.sha256_cert_fingerprints).toEqual([
      ANDROID_CERT_SHA256.toUpperCase().match(/../g)?.join(':'),
    ]);
  });

  it('les octets passent en base64url, sans remplissage', () => {
    const bytes = Uint8Array.from([251, 255, 191, 0, 1]);
    expect(toBase64url(bytes.buffer)).toBe('-_-_AAE');
    expect(toBytes('-_-_AAE')).toEqual(bytes);
  });
});
