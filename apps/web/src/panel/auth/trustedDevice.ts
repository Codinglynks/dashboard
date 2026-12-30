/**
 * Appareil de confiance : clé WebAuthn gardée dans la puce du téléphone, qui ouvre le panel Admin avec l'empreinte ou le code
 * de l'écran de verrouillage. L'API choisit les options et vérifie tout ; ce fichier ne fait que les transmettre.
 */
import type {
  DeviceCreationOptions,
  DeviceRequestOptions,
  DeviceUnlockResponse,
  TrustedDevice,
  TrustedDeviceCreated,
} from '@panel/shared';
import { api, ApiError } from '../../api';

const STORAGE_KEY = 'panel-trusted-device';

/** Identifiant (non secret) de cet appareil dans la liste du compte : évite de demander lequel utiliser. */
export function rememberedDevice(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function rememberDevice(id: string | null): void {
  try {
    if (id) localStorage.setItem(STORAGE_KEY, id);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Stockage indisponible : l'appareil reste utilisable depuis la fenêtre du code.
  }
}

/** Seul Android sait prouver que la clé ne quitte pas l'appareil : l'API refuserait les autres. */
export async function canTrustDevice(): Promise<boolean> {
  if (!/Android/.test(navigator.userAgent) || !('PublicKeyCredential' in window)) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function toBytes(base64url: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  );
}

export function toBase64url(bytes: ArrayBuffer): string {
  let text = '';
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const DEVICE_ERRORS: Record<string, string> = {
  NotAllowedError: 'Demande annulée ou expirée.',
  AbortError: 'Demande annulée ou expirée.',
  InvalidStateError: 'Cet appareil est déjà un appareil de confiance.',
};

/** Refus du navigateur ou du téléphone, affiché comme une erreur de l'API. */
export function deviceError(err: unknown): unknown {
  if (err instanceof ApiError) return err;
  const name = err instanceof Error ? err.name : '';
  return new ApiError(
    0,
    'device',
    DEVICE_ERRORS[name] ?? 'Cet appareil ne permet pas d’utiliser une clé de confiance.',
  );
}

async function credential<T extends AuthenticatorResponse>(
  request: Promise<Credential | null>,
): Promise<{ id: string; rawId: string; type: 'public-key'; response: T }> {
  const result = (await request) as PublicKeyCredential | null;
  if (!result) throw new DOMException('', 'NotAllowedError');
  return {
    id: result.id,
    rawId: toBase64url(result.rawId),
    type: 'public-key',
    response: result.response as T,
  };
}

async function deviceName(): Promise<string> {
  const { userAgentData } = navigator as Navigator & {
    userAgentData?: { getHighEntropyValues: (hints: string[]) => Promise<{ model?: string }> };
  };
  const model = await userAgentData
    ?.getHighEntropyValues(['model'])
    .then((values) => values.model)
    .catch(() => undefined);
  return model?.trim().slice(0, 60) || 'Appareil Android';
}

/** Ajoute cet appareil ; `code` est un code TOTP. */
export async function trustThisDevice(code: string): Promise<TrustedDevice> {
  const options = await api.post<DeviceCreationOptions>('/api/account/trusted-devices/options', {
    code,
  });
  try {
    const { response, ...key } = await credential<AuthenticatorAttestationResponse>(
      navigator.credentials.create({
        publicKey: {
          ...options,
          challenge: toBytes(options.challenge),
          user: { ...options.user, id: toBytes(options.user.id) },
          excludeCredentials: options.excludeCredentials.map((c) => ({ ...c, id: toBytes(c.id) })),
        } as PublicKeyCredentialCreationOptions,
      }),
    );
    const { device } = await api.post<TrustedDeviceCreated>('/api/account/trusted-devices', {
      name: await deviceName(),
      credential: {
        ...key,
        response: {
          clientDataJSON: toBase64url(response.clientDataJSON),
          attestationObject: toBase64url(response.attestationObject),
        },
      },
    });
    rememberDevice(device.id);
    return device;
  } catch (err) {
    throw deviceError(err);
  }
}

let pending: Promise<DeviceUnlockResponse> | null = null;

/**
 * Ouvre le panel Admin avec cet appareil. Sans `deviceId`, le téléphone cherche lui-même sa clé parmi celles du compte.
 * Une demande déjà affichée est reprise : le navigateur n'en accepte qu'une à la fois.
 */
export function unlockWithDevice(deviceId?: string): Promise<DeviceUnlockResponse> {
  pending ??= requestUnlock(deviceId).finally(() => {
    pending = null;
  });
  return pending;
}

async function requestUnlock(deviceId?: string): Promise<DeviceUnlockResponse> {
  try {
    const options = await api.post<DeviceRequestOptions>('/api/admin/unlock/device/options', {
      deviceId,
    });
    const { response, ...key } = await credential<AuthenticatorAssertionResponse>(
      navigator.credentials.get({
        publicKey: {
          ...options,
          challenge: toBytes(options.challenge),
          allowCredentials: options.allowCredentials.map((c) => ({ ...c, id: toBytes(c.id) })),
        },
      }),
    );
    const unlocked = await api.post<DeviceUnlockResponse>('/api/admin/unlock/device', {
      credential: {
        ...key,
        response: {
          clientDataJSON: toBase64url(response.clientDataJSON),
          authenticatorData: toBase64url(response.authenticatorData),
          signature: toBase64url(response.signature),
        },
      },
    });
    rememberDevice(unlocked.deviceId);
    return unlocked;
  } catch (err) {
    // Retiré depuis un autre appareil : il n'est plus proposé d'office.
    if (err instanceof ApiError && err.code === 'device_not_trusted') rememberDevice(null);
    throw deviceError(err);
  }
}
