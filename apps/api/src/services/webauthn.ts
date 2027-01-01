import {
  AttestationApplicationId,
  id_ce_keyDescription,
  NonStandardKeyDescription,
  SecurityLevel,
  VerifiedBootState,
} from '@peculiar/asn1-android';
import { AsnParser, type OctetString } from '@peculiar/asn1-schema';
import { Certificate } from '@peculiar/asn1-x509';
import {
  SettingsService,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type VerifiedRegistrationResponse,
} from '@simplewebauthn/server';
import {
  convertCertBufferToPEM,
  decodeAttestationObject,
  isoBase64URL,
  validateCertificatePath,
} from '@simplewebauthn/server/helpers';
import {
  ANDROID_CERT_SHA256,
  ANDROID_PACKAGE,
  type DeviceAssertion,
  type DeviceRegistration,
} from '@panel/shared';
import { b64ToBytes } from '../lib/crypto';
import { ES256 } from './trusted-devices';

/**
 * Vérification des clés des appareils de confiance. Chargé à la demande (`import()`) : les autres requêtes n'en ont pas
 * besoin.
 *
 * Une clé synchronisée peut prétendre ne pas l'être ; seule l'attestation matérielle d'Android prouve le contraire. Elle est
 * signée par la puce du téléphone, sous une racine de Google, et dit comment la clé a été créée.
 */

const GMS_PACKAGE = 'com.google.android.gms';
/**
 * Certificats de signature des services Google Play (SHA-256), ceux que vérifie `GoogleSignatureVerifier` dans la
 * bibliothèque play-services-basement 18.9.0. Le premier est celui des attestations observées.
 */
const GMS_CERTIFICATES = new Set([
  'f0fd6c5b410f25cb25c3b53346c8972fae30f8ee7411df910480ad6b2d60db83',
  '7ce83c1b71f3d572fed04c8d40c5cb10ff75e6d87d9df6fbd53f0468c2905053',
  '8fd4a0e7b8eb7c726d2dac79445b2c7931f62b7eb692f5044bdcfdfaad070a36',
  '5f2391277b1dbd489000467e4c2fa6af802430080457dce2f618992e9dfb5402',
]);
const REVOCATION_LIST = 'https://android.googleapis.com/attestation/status';

/** Constantes de KeyMint (hardware/interfaces/security/keymint). */
const PURPOSE_SIGN = 2;
const ORIGIN_GENERATED = 0;
/** Mot de passe ou schéma de l'écran de verrouillage (1), biométrie forte (2). */
const AUTH_TYPES = 1 | 2;
/** Validité d'une empreinte ou d'un code, en secondes, au-delà de laquelle la puce refuse de signer (10 observé). */
const AUTH_TIMEOUT_MAX = 30;
/** Âge maximum des correctifs de sécurité à l'ajout, en mois : celui que Google retient pour un appareil sûr. */
const PATCH_AGE_MAX = 12;

// Racines de Google fournies par la bibliothèque, réécrites dans sa forme de comparaison : trois sur quatre commencent par un
// saut de ligne, et n'étaient donc jamais reconnues (tous les téléphones récents étaient refusés).
SettingsService.setRootCertificates({
  identifier: 'android-key',
  certificates: SettingsService.getRootCertificates({ identifier: 'android-key' }).map((pem) =>
    Uint8Array.from(b64ToBytes(pem.replace(/-----[A-Z ]+-----|\s/g, ''))),
  ),
});

/** Appareil ou réponse refusés ; `reason` va dans les journaux. */
export class DeviceRefused extends Error {
  constructor(public reason: string) {
    super(reason);
  }
}

/** Téléphone sûr par ailleurs, mais sans correctif de sécurité récent : une mise à jour suffit. */
export class DeviceOutdated extends DeviceRefused {}

/** Liste de révocation injoignable : rien n'est accepté sans elle. */
export class RevocationUnavailable extends Error {}

function requireThat(condition: boolean, reason: string): asserts condition {
  if (!condition) throw new DeviceRefused(reason);
}

const toHex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Selon le champ, la bibliothèque rend l'objet annoncé ou directement ses octets. */
const octets = (value: OctetString | ArrayBuffer): ArrayBuffer =>
  value instanceof ArrayBuffer ? value : value.buffer;

export interface ExpectedCredential {
  rpId: string;
  /** Origines acceptées : le site, et l'application Android signée avec la clé de Panel. */
  origins: string[];
  /** Consomme le défi ; faux s'il est inconnu, expiré ou déjà utilisé. */
  consumeChallenge: (challenge: string) => Promise<boolean>;
}

/** Contrôle la clé d'un nouvel appareil et rend ce qu'il faut garder. */
export async function verifyDeviceRegistration(
  credential: DeviceRegistration,
  expected: ExpectedCredential,
): Promise<{ credentialId: string; publicKey: string; counter: number }> {
  let result: VerifiedRegistrationResponse;
  try {
    result = await verifyRegistrationResponse({
      response: { ...credential, clientExtensionResults: {} },
      expectedChallenge: expected.consumeChallenge,
      expectedOrigin: expected.origins,
      expectedRPID: expected.rpId,
      requireUserVerification: true,
      supportedAlgorithmIDs: [ES256],
    });
  } catch (err) {
    throw invalid(err);
  }
  requireThat(result.verified, 'attestation_invalid');
  const info = result.registrationInfo;
  // `none` : gestionnaire de mots de passe ou clé synchronisée ; les autres formats ne prouvent pas tout ce qui suit.
  requireThat(info.fmt === 'android-key', `format_${info.fmt}`);
  assertNotSynced(info);
  const chain = decodeAttestationObject(info.attestationObject).get('attStmt').get('x5c');
  requireThat(chain !== undefined && chain.length > 1, 'no_certificate');
  const certificates = chain.map((der) => AsnParser.parse(der, Certificate));
  assertRecentPatches(assertHardwareKey(certificates));
  await assertNotRevoked(certificates);
  return {
    credentialId: info.credential.id,
    publicKey: isoBase64URL.fromBuffer(info.credential.publicKey),
    counter: info.credential.counter,
  };
}

/** Contrôle la signature d'un appareil connu ; rend le nouveau compteur. */
export async function verifyDeviceAssertion(
  credential: DeviceAssertion,
  device: { credentialId: string; publicKey: string; counter: number },
  expected: ExpectedCredential,
): Promise<number> {
  let result: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
  try {
    result = await verifyAuthenticationResponse({
      response: { ...credential, clientExtensionResults: {} },
      expectedChallenge: expected.consumeChallenge,
      expectedOrigin: expected.origins,
      expectedRPID: expected.rpId,
      requireUserVerification: true,
      credential: {
        id: device.credentialId,
        publicKey: isoBase64URL.toBuffer(device.publicKey),
        counter: device.counter,
      },
    });
  } catch (err) {
    throw invalid(err);
  }
  requireThat(result.verified, 'signature_invalid');
  assertNotSynced(result.authenticationInfo);
  return result.authenticationInfo.newCounter;
}

function invalid(err: unknown): DeviceRefused {
  // Première ligne seulement : la suite peut contenir un certificat.
  const message = err instanceof Error ? (err.message.split('\n')[0] ?? '') : '';
  return new DeviceRefused(message.slice(0, 160) || 'invalid_response');
}

function assertNotSynced(info: { credentialDeviceType: string; credentialBackedUp: boolean }) {
  requireThat(info.credentialDeviceType === 'singleDevice' && !info.credentialBackedUp, 'synced');
}

/**
 * Description de la clé, signée par la puce : créée dedans, non exportable, sur un téléphone au démarrage vérifié.
 */
function readHardwareKey(certificates: Certificate[]): NonStandardKeyDescription {
  const descriptions = certificates.map((certificate) =>
    certificate.tbsCertificate.extensions?.find((e) => e.extnID === id_ce_keyDescription),
  );
  const own = descriptions[0];
  // Une description plus haut dans la chaîne : certificat fabriqué avec une clé créée par une application.
  requireThat(own !== undefined && !descriptions.slice(1).some(Boolean), 'certificate_chain');
  const key = AsnParser.parse(own.extnValue, NonStandardKeyDescription);
  requireThat(
    key.attestationSecurityLevel >= SecurityLevel.trustedEnvironment &&
      key.keymasterSecurityLevel >= SecurityLevel.trustedEnvironment,
    'software_key',
  );
  requireThat(key.teeEnforced.findProperty('origin') === ORIGIN_GENERATED, 'imported_key');
  const boot = key.teeEnforced.findProperty('rootOfTrust');
  requireThat(
    boot?.deviceLocked === true && boot.verifiedBootState === VerifiedBootState.verified,
    'unverified_boot',
  );
  return key;
}

/** La clé a été demandée par cette application et aucune autre, signée avec l'un de ces certificats. */
function assertApplication(
  key: NonStandardKeyDescription,
  packageName: string,
  certificates: ReadonlySet<string>,
): void {
  const applicationId = key.softwareEnforced.findProperty('attestationApplicationId');
  requireThat(applicationId !== undefined, 'unknown_application');
  const app = AsnParser.parse(octets(applicationId), AttestationApplicationId);
  const names = app.packageInfos.map((p) => new TextDecoder().decode(octets(p.packageName)));
  requireThat(
    names.includes(packageName) &&
      app.signatureDigests.length > 0 &&
      app.signatureDigests.every((digest) => certificates.has(toHex(octets(digest)))),
    'unknown_application',
  );
}

/**
 * Clé d'un appareil de confiance : inutilisable sans empreinte ou code récent, créée par les services Google Play (qui
 * affichent la demande et posent le drapeau « vérifié »).
 */
function assertHardwareKey(certificates: Certificate[]): NonStandardKeyDescription['teeEnforced'] {
  const key = readHardwareKey(certificates);
  const { teeEnforced: hardware, softwareEnforced: software } = key;
  const purposes = [...(hardware.findProperty('purpose') ?? [])];
  requireThat(purposes.length === 1 && purposes[0] === PURPOSE_SIGN, 'key_purpose');

  const present = (name: 'noAuthRequired' | 'allowWhileOnBody') =>
    [hardware, software].some((list) => list.findProperty(name) !== undefined);
  const authType = hardware.findProperty('userAuthType') ?? 0;
  // Sans `authTimeout`, la puce exige une authentification pour chaque signature.
  const authTimeout = hardware.findProperty('authTimeout') ?? 0;
  requireThat(
    !present('noAuthRequired') &&
      !present('allowWhileOnBody') &&
      (authType & AUTH_TYPES) !== 0 &&
      (authType & ~AUTH_TYPES) === 0 &&
      authTimeout <= AUTH_TIMEOUT_MAX,
    'no_user_verification',
  );

  assertApplication(key, GMS_PACKAGE, GMS_CERTIFICATES);
  return hardware;
}

/** Certificats d'une attestation : trois à cinq selon les téléphones. */
const CHAIN_MAX = 8;

/**
 * Preuve que la requête vient de l'application publiée, sur un téléphone non modifié : Android a fait attester le défi par la
 * puce, avec le nom et la signature de l'application qui le demandait. Aucune ancienneté de correctif n'est exigée.
 */
export async function verifyAppAttestation(
  chain: string[],
  consumeChallenge: (challenge: string) => Promise<boolean>,
): Promise<void> {
  requireThat(chain.length > 1 && chain.length <= CHAIN_MAX, 'no_certificate');
  let pems: string[];
  let certificates: Certificate[];
  let key: NonStandardKeyDescription;
  try {
    const ders = chain.map((certificate) => Uint8Array.from(b64ToBytes(certificate)));
    pems = ders.map(convertCertBufferToPEM);
    certificates = ders.map((der) => AsnParser.parse(der, Certificate));
    key = readHardwareKey(certificates);
  } catch (err) {
    throw err instanceof DeviceRefused ? err : invalid(err);
  }
  assertApplication(key, ANDROID_PACKAGE, new Set([ANDROID_CERT_SHA256]));
  // Le défi d'abord : sans lui, les signatures ne sont même pas calculées.
  const challenge = new TextDecoder().decode(octets(key.attestationChallenge));
  requireThat(await consumeChallenge(challenge), 'challenge');
  const root = pems.pop()!;
  const roots = SettingsService.getRootCertificates({ identifier: 'android-key' });
  requireThat(roots.includes(root), 'unknown_root');
  try {
    await validateCertificatePath(pems, [root]);
  } catch (err) {
    throw invalid(err);
  }
  await assertNotRevoked(certificates);
}

/** Correctifs du système et, si la puce les indique, ceux du fabricant : dates `AAAAMM` ou `AAAAMMJJ` qu'elle a signées. */
function assertRecentPatches(hardware: NonStandardKeyDescription['teeEnforced']): void {
  const now = new Date();
  const oldest = now.getUTCFullYear() * 12 + now.getUTCMonth() - PATCH_AGE_MAX;
  const check = (name: 'osPatchLevel' | 'vendorPatchLevel', level: number) => {
    const month = Number(String(level).slice(0, 6));
    if (Math.floor(month / 100) * 12 + (month % 100) - 1 < oldest) {
      throw new DeviceOutdated(`${name}_${level}`);
    }
  };
  check('osPatchLevel', hardware.findProperty('osPatchLevel') ?? 0);
  const vendor = hardware.findProperty('vendorPatchLevel');
  if (vendor !== undefined) check('vendorPatchLevel', vendor);
}

/** Certificats retirés par Google (clé extraite d'un téléphone, puce compromise). */
async function assertNotRevoked(certificates: Certificate[]): Promise<void> {
  let entries: Record<string, unknown> | undefined;
  try {
    const res = await fetch(REVOCATION_LIST, { signal: AbortSignal.timeout(10_000) });
    if (res.ok) entries = ((await res.json()) as { entries?: Record<string, unknown> }).entries;
  } catch {
    /* traité juste après */
  }
  if (!entries) throw new RevocationUnavailable();
  for (const { tbsCertificate } of certificates) {
    const serial = BigInt(`0x${toHex(tbsCertificate.serialNumber)}`);
    // La liste mêle les deux écritures : hexadécimale (documentée) et décimale.
    requireThat(!(serial.toString(16) in entries) && !(serial.toString() in entries), 'revoked');
  }
}
