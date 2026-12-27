/**
 * Firebase Cloud Messaging (API HTTP v1), pour l'application Android. Le contenu est déjà chiffré pour l'appareil
 * (lib/webpush.ts) : Google l'achemine sans pouvoir le lire.
 */
import type { Bindings } from '../env';
import { b64UrlToBytes, bytesToB64Url, decryptJson, encryptJson } from './crypto';
import { nowIso, nowSec } from './http';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_ROW = 'fcm_token';
const TOKEN_CONTEXT = 'push-fcm-token';
const TIMEOUT_MS = 10_000;
/** Appareil désinstallé ou désabonné, ou d'un autre projet Firebase. */
const GONE_CODES = ['UNREGISTERED', 'SENDER_ID_MISMATCH'];

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

/** Compte de service (secret `FCM_SERVICE_ACCOUNT`) ; null s'il est absent ou illisible. */
export function fcmAccount(env: Bindings): ServiceAccount | null {
  try {
    const account = JSON.parse(env.FCM_SERVICE_ACCOUNT ?? '') as Partial<ServiceAccount> | null;
    return account?.project_id && account.client_email && account.private_key
      ? (account as ServiceAccount)
      : null;
  } catch {
    return null;
  }
}

async function signedAssertion(account: ServiceAccount): Promise<string> {
  const part = (value: unknown) => bytesToB64Url(new TextEncoder().encode(JSON.stringify(value)));
  const now = nowSec();
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: account.client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  })}`;
  const pem = account.private_key.replace(/-----[^-]+-----|\s/g, '');
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey(
    'pkcs8',
    b64UrlToBytes(pem) as BufferSource,
    algorithm,
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(algorithm, key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${bytesToB64Url(new Uint8Array(signature))}`;
}

/** Jeton d'envoi, valable une heure et gardé chiffré : un seul échange pour tous les comptes d'un passage du cron. */
export async function fcmAccessToken(env: Bindings, account: ServiceAccount): Promise<string> {
  const row = await env.DB.prepare('SELECT value FROM app_state WHERE key = ?')
    .bind(TOKEN_ROW)
    .first<{ value: string }>();
  const stored =
    row &&
    (await decryptJson<{ token: string; owner: string; expiresAt: number }>(
      env,
      TOKEN_CONTEXT,
      row.value,
    ).catch(() => null));
  if (stored && stored.owner === account.client_email && stored.expiresAt > nowSec()) {
    return stored.token;
  }
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: await signedAssertion(account),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!res.ok || !data.access_token) throw new Error(`Jeton Firebase refusé (${res.status})`);
  const value = await encryptJson(env, TOKEN_CONTEXT, {
    token: data.access_token,
    owner: account.client_email,
    // Marge : il ne doit pas expirer pendant un envoi.
    expiresAt: nowSec() + (data.expires_in ?? 3600) - 300,
  });
  await env.DB.prepare(
    `INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  )
    .bind(TOKEN_ROW, value, nowIso())
    .run();
  return data.access_token;
}

/** Envoie un contenu chiffré ; renvoie le statut HTTP, 410 si l'appareil n'existe plus. */
export async function sendFcm(
  account: ServiceAccount,
  accessToken: string,
  fid: string,
  payload: Uint8Array,
  ttlSec: number,
): Promise<number> {
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          fid,
          data: { payload: bytesToB64Url(payload) },
          // Affichée aussitôt, même quand Android a mis le téléphone en veille.
          android: { priority: 'HIGH', ttl: `${ttlSec}s` },
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  if (res.ok) {
    await res.body?.cancel();
    return res.status;
  }
  const { error } = (await res.json().catch(() => ({}))) as {
    error?: { details?: { errorCode?: string }[] };
  };
  return error?.details?.some((d) => GONE_CODES.includes(d.errorCode ?? '')) ? 410 : res.status;
}
