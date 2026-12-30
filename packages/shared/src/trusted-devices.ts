import { z } from 'zod';
import { totpCodeSchema } from './auth';

/**
 * Appareils de confiance : ils ouvrent le panel Admin avec l'empreinte ou le code de l'écran de verrouillage, par WebAuthn.
 * La clé reste dans la puce de l'appareil ; l'API n'accepte que celles dont Android le prouve (services/webauthn.ts).
 */

/** Nombre maximum d'appareils de confiance par compte. */
export const TRUSTED_DEVICES_MAX = 10;

/** Identifiant de l'application Android publiée. */
export const ANDROID_PACKAGE = 'app.panel.dashboard';
/**
 * Empreinte SHA-256 du certificat qui signe l'APK publié (`keytool -list`, docs/android.md). Aussi dans
 * apps/web/public/.well-known/assetlinks.json, qui autorise l'application à se servir des clés du site.
 */
export const ANDROID_CERT_SHA256 =
  '86f4866d55d921db27ec425a9bdee8ff0d8368061d59515fe06f346479ceb981';

export interface TrustedDevice {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface TrustedDevicesResponse {
  devices: TrustedDevice[];
}

export interface TrustedDeviceCreated {
  device: TrustedDevice;
}

/** Options de `navigator.credentials.create`, octets en base64url. */
export interface DeviceCreationOptions {
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  challenge: string;
  pubKeyCredParams: { type: 'public-key'; alg: number }[];
  timeout: number;
  excludeCredentials: { type: 'public-key'; id: string }[];
  authenticatorSelection: {
    authenticatorAttachment: 'platform';
    residentKey: 'discouraged';
    requireResidentKey: false;
    userVerification: 'required';
  };
  attestation: 'direct';
  attestationFormats: string[];
}

/** Options de `navigator.credentials.get`, octets en base64url. */
export interface DeviceRequestOptions {
  rpId: string;
  challenge: string;
  timeout: number;
  allowCredentials: { type: 'public-key'; id: string; transports: ['internal'] }[];
  userVerification: 'required';
}

export interface DeviceUnlockResponse {
  ok: true;
  adminUnlockSeconds: number;
  /** Appareil reconnu : ce navigateur s'en souvient pour demander directement l'empreinte. */
  deviceId: string;
}

const base64url = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/);

const credentialSchema = <T extends z.ZodRawShape>(response: T) =>
  z.object({
    id: base64url(1400),
    rawId: base64url(1400),
    type: z.literal('public-key'),
    response: z.object({ clientDataJSON: base64url(4000), ...response }),
  });

/** Le code autorise l'ajout d'un appareil ; il est vérifié avant de créer la clé. */
export const trustedDeviceOptionsSchema = z.object({ code: totpCodeSchema });

export const trustedDeviceCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  credential: credentialSchema({ attestationObject: base64url(40_000) }),
});
export type DeviceRegistration = z.infer<typeof trustedDeviceCreateSchema>['credential'];

/** Sans `deviceId`, tous les appareils du compte sont proposés. */
export const deviceUnlockOptionsSchema = z.object({ deviceId: z.string().max(64).optional() });

export const deviceUnlockSchema = z.object({
  credential: credentialSchema({
    authenticatorData: base64url(4000),
    signature: base64url(1000),
  }),
});
export type DeviceAssertion = z.infer<typeof deviceUnlockSchema>['credential'];
