import {
  AttestationApplicationId,
  AttestationPackageInfo,
  AuthorizationList,
  IntegerSet,
  KeyDescription,
  RootOfTrust,
  SecurityLevel,
  VerifiedBootState,
} from '@peculiar/asn1-android';
import { AsnSerializer, OctetString } from '@peculiar/asn1-schema';
import {
  BasicConstraintsExtension,
  Extension,
  X509CertificateGenerator,
  type X509Certificate,
} from '@peculiar/x509';
import { SettingsService } from '@simplewebauthn/server';
import {
  ANDROID_CERT_SHA256,
  ANDROID_PACKAGE,
  type DeviceCreationOptions,
  type DeviceRequestOptions,
} from '@panel/shared';
import { b64UrlToBytes, bytesToB64, bytesToB64Url } from '../src/lib/crypto';
import { ORIGIN } from './helpers';

/** Téléphone Android simulé : clé P-256, attestation `android-key` signée par une racine propre aux tests. */

const EC = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const;
const GMS_DIGEST = 'f0fd6c5b410f25cb25c3b53346c8972fae30f8ee7411df910480ad6b2d60db83';
const KEY_DESCRIPTION = '1.3.6.1.4.1.11129.2.1.17';
const encoder = new TextEncoder();

/** Mois du correctif, `AAAAMM`, il y a `age` mois. */
export function patchLevel(age: number): number {
  const now = new Date();
  const months = now.getUTCFullYear() * 12 + now.getUTCMonth() - age;
  return Math.floor(months / 12) * 100 + (months % 12) + 1;
}

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};
const sha256 = async (data: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', data));
const hex = (value: string) => Uint8Array.from(value.match(/../g)!, (b) => parseInt(b, 16));

/** Encodeur CBOR minimal : entiers, octets, textes, tableaux et tables. */
function cbor(value: unknown): Uint8Array {
  const head = (major: number, n: number) =>
    n < 24
      ? Uint8Array.of((major << 5) | n)
      : n < 256
        ? Uint8Array.of((major << 5) | 24, n)
        : Uint8Array.of((major << 5) | 25, n >> 8, n & 255);
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (value instanceof Uint8Array) return concat(head(2, value.length), value);
  if (typeof value === 'string') {
    const text = encoder.encode(value);
    return concat(head(3, text.length), text);
  }
  if (Array.isArray(value)) return concat(head(4, value.length), ...value.map(cbor));
  const entries = [...(value as Map<unknown, unknown>)];
  return concat(head(5, entries.length), ...entries.flatMap(([k, v]) => [cbor(k), cbor(v)]));
}

/** Signature ECDSA de WebCrypto (r || s) en DER, comme celle d'un téléphone. */
function toDer(raw: Uint8Array): Uint8Array {
  const integer = (bytes: Uint8Array) => {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start++;
    const trimmed = bytes.slice(start);
    const value = trimmed[0]! & 0x80 ? concat(Uint8Array.of(0), trimmed) : trimmed;
    return concat(Uint8Array.of(2, value.length), value);
  };
  const body = concat(integer(raw.slice(0, 32)), integer(raw.slice(32)));
  return concat(Uint8Array.of(0x30, body.length), body);
}

let authority: Promise<{ keys: CryptoKeyPair; root: X509Certificate }> | undefined;

/** Racine de test, ajoutée à celles de Google. */
function testAuthority() {
  authority ??= (async () => {
    const keys = (await crypto.subtle.generateKey(EC, true, ['sign', 'verify'])) as CryptoKeyPair;
    const root = await X509CertificateGenerator.createSelfSigned({
      serialNumber: '0a11',
      name: 'CN=Test Root',
      notBefore: new Date(Date.now() - 86400_000),
      notAfter: new Date(Date.now() + 86400_000),
      signingAlgorithm: EC,
      keys,
      extensions: [new BasicConstraintsExtension(true, undefined, true)],
    });
    return { keys, root };
  })();
  return authority;
}

export async function trustTestAuthority(): Promise<void> {
  const { root } = await testAuthority();
  SettingsService.setRootCertificates({
    identifier: 'android-key',
    certificates: [new Uint8Array(root.rawData)],
  });
}

export interface KeyTraits {
  /** Attestation renvoyée ; `none` : gestionnaire de mots de passe. */
  format?: 'android-key' | 'none';
  securityLevel?: SecurityLevel;
  hardware?: Partial<AuthorizationList>;
  software?: Partial<AuthorizationList>;
  packageName?: string;
  packageDigest?: string;
  boot?: Partial<RootOfTrust>;
  serialNumber?: string;
}

export interface SignTraits {
  origin?: string;
  rpId?: string;
  /** Drapeaux WebAuthn ; 0x05 : présent et vérifié. */
  flags?: number;
  challenge?: string;
  type?: string;
}

const UP_UV = 0x05;
const ATTESTED = 0x40;

export class FakePhone {
  id = '';
  counter = 0;
  private keys!: CryptoKeyPair;

  private async clientData(type: string, challenge: string, traits: SignTraits) {
    const text = JSON.stringify({
      type: traits.type ?? type,
      challenge: traits.challenge ?? challenge,
      origin: traits.origin ?? ORIGIN,
      crossOrigin: false,
    });
    const bytes = encoder.encode(text);
    return { bytes, hash: await sha256(bytes) };
  }

  private async authData(rpId: string, flags: number, attested = new Uint8Array()) {
    const counter = new Uint8Array(4);
    new DataView(counter.buffer).setUint32(0, this.counter);
    return concat(await sha256(encoder.encode(rpId)), Uint8Array.of(flags), counter, attested);
  }

  private async sign(data: Uint8Array) {
    return toDer(new Uint8Array(await crypto.subtle.sign(EC, this.keys.privateKey, data)));
  }

  async create(options: DeviceCreationOptions, traits: KeyTraits & SignTraits = {}) {
    this.keys = (await crypto.subtle.generateKey(EC, true, ['sign', 'verify'])) as CryptoKeyPair;
    const jwk = (await crypto.subtle.exportKey('jwk', this.keys.publicKey)) as JsonWebKey;
    const rawId = crypto.getRandomValues(new Uint8Array(65));
    this.id = bytesToB64Url(rawId);
    const cose = cbor(
      new Map<number, unknown>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, b64UrlToBytes(jwk.x!)],
        [-3, b64UrlToBytes(jwk.y!)],
      ]),
    );
    const client = await this.clientData('webauthn.create', options.challenge, traits);
    const authData = await this.authData(
      traits.rpId ?? options.rp.id,
      (traits.flags ?? UP_UV) | ATTESTED,
      concat(new Uint8Array(16), Uint8Array.of(0, rawId.length), rawId, cose),
    );
    const format = traits.format ?? 'android-key';
    const statement = new Map<string, unknown>();
    if (format === 'android-key') {
      statement.set('alg', -7);
      statement.set('sig', await this.sign(concat(authData, client.hash)));
      statement.set('x5c', await this.certificates(client.hash, traits));
    }
    const attestationObject = cbor(
      new Map<string, unknown>([
        ['fmt', format],
        ['attStmt', statement],
        ['authData', authData],
      ]),
    );
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key' as const,
      response: {
        clientDataJSON: bytesToB64Url(client.bytes),
        attestationObject: bytesToB64Url(attestationObject),
      },
    };
  }

  /** Chaîne d'attestation demandée par l'application elle-même, comme `AndroidKeyStore`. */
  async attest(challenge: string, traits: KeyTraits = {}): Promise<string> {
    this.keys = (await crypto.subtle.generateKey(EC, true, ['sign', 'verify'])) as CryptoKeyPair;
    const chain = await this.certificates(encoder.encode(challenge), {
      packageName: ANDROID_PACKAGE,
      packageDigest: ANDROID_CERT_SHA256,
      ...traits,
    });
    return chain.map(bytesToB64).join(',');
  }

  private async certificates(challenge: Uint8Array, traits: KeyTraits): Promise<Uint8Array[]> {
    const { keys, root } = await testAuthority();
    const level = traits.securityLevel ?? SecurityLevel.trustedEnvironment;
    const octets = (bytes: Uint8Array) => new OctetString(bytes);
    const application = new AttestationApplicationId({
      packageInfos: [
        new AttestationPackageInfo({
          packageName: octets(encoder.encode(traits.packageName ?? 'com.google.android.gms')),
          version: 1,
        }),
      ],
      signatureDigests: [octets(hex(traits.packageDigest ?? GMS_DIGEST))],
    });
    const description = new KeyDescription({
      attestationVersion: 300,
      attestationSecurityLevel: level,
      keymasterVersion: 300,
      keymasterSecurityLevel: level,
      attestationChallenge: octets(challenge),
      uniqueId: octets(new Uint8Array()),
      softwareEnforced: new AuthorizationList({
        attestationApplicationId: octets(new Uint8Array(AsnSerializer.serialize(application))),
        ...traits.software,
      }),
      teeEnforced: new AuthorizationList({
        purpose: new IntegerSet([2]),
        algorithm: 3,
        keySize: 256,
        userAuthType: 3,
        authTimeout: 10,
        origin: 0,
        osPatchLevel: patchLevel(1),
        vendorPatchLevel: patchLevel(1) * 100 + 5,
        rootOfTrust: new RootOfTrust({
          verifiedBootKey: octets(new Uint8Array(32)),
          deviceLocked: true,
          verifiedBootState: VerifiedBootState.verified,
          verifiedBootHash: octets(new Uint8Array(32)),
          ...traits.boot,
        }),
        ...traits.hardware,
      }),
    });
    const leaf = await X509CertificateGenerator.create({
      serialNumber: traits.serialNumber ?? '01',
      subject: 'CN=Android Keystore Key',
      issuer: root.subject,
      notBefore: new Date(Date.now() - 3600_000),
      notAfter: new Date(Date.now() + 3600_000),
      signingAlgorithm: EC,
      publicKey: this.keys.publicKey,
      signingKey: keys.privateKey,
      extensions: [new Extension(KEY_DESCRIPTION, false, AsnSerializer.serialize(description))],
    });
    return [new Uint8Array(leaf.rawData), new Uint8Array(root.rawData)];
  }

  async get(options: DeviceRequestOptions, traits: SignTraits = {}) {
    const client = await this.clientData('webauthn.get', options.challenge, traits);
    const authData = await this.authData(traits.rpId ?? options.rpId, traits.flags ?? UP_UV);
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key' as const,
      response: {
        clientDataJSON: bytesToB64Url(client.bytes),
        authenticatorData: bytesToB64Url(authData),
        signature: bytesToB64Url(await this.sign(concat(authData, client.hash))),
      },
    };
  }
}
