/**
 * Notifications push de cet appareil (Web Push) : abonnement du navigateur, enregistré par l'API pour la session.
 * Le service worker (sw/service-worker.ts) affiche les notifications reçues.
 */
import type { PushStatus } from '@panel/shared';
import { api, ApiError } from '../../api';

/** `unsupported` : navigateur sans Web Push ; `blocked` : notifications refusées dans ses réglages. */
export type PushDevice = 'unsupported' | 'blocked' | 'off' | 'on';

/** Compte pour lequel cet appareil est abonné : le réabonne après une reconnexion, jamais pour un autre compte. */
const OWNER_KEY = 'panel:push';
const RELEASE_TIMEOUT_MS = 2000;

function readOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

function writeOwner(userId: string | null): void {
  try {
    if (userId) localStorage.setItem(OWNER_KEY, userId);
    else localStorage.removeItem(OWNER_KEY);
  } catch {
    /* stockage indisponible */
  }
}

/** Service worker prêt à recevoir des notifications (absent en développement et sur les navigateurs sans push). */
async function pushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    return null;
  }
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}

const toBase64Url = (key: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(key)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

async function subscribe(registration: ServiceWorkerRegistration, userId: string): Promise<void> {
  const { publicKey } = await api.get<PushStatus>('/api/push');
  let subscription = await registration.pushManager.getSubscription();
  const key = subscription?.options.applicationServerKey;
  // Abonnement fait avec une ancienne clé du serveur : il ne recevrait plus rien.
  if (subscription && (!key || toBase64Url(key) !== publicKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: publicKey,
  });
  const { endpoint, keys } = subscription.toJSON();
  await api.put('/api/push/subscription', { endpoint, keys });
  writeOwner(userId);
}

export async function readPushDevice(): Promise<PushDevice> {
  const registration = await pushRegistration();
  if (!registration) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return (await registration.pushManager.getSubscription()) ? 'on' : 'off';
}

/** Demande l'autorisation puis abonne l'appareil. À appeler depuis un clic (exigé par les navigateurs). */
export async function enablePush(userId: string): Promise<PushDevice> {
  const registration = await pushRegistration();
  if (!registration) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  try {
    await subscribe(registration, userId);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      0,
      'push_subscribe',
      'Le navigateur n’a pas pu s’abonner aux notifications. Vérifiez votre connexion, puis réessayez.',
    );
  }
  return 'on';
}

export async function disablePush(): Promise<PushDevice> {
  await api.del('/api/push/subscription');
  writeOwner(null);
  await (await (await pushRegistration())?.pushManager.getSubscription())?.unsubscribe();
  return readPushDevice();
}

/** À l'ouverture : rattache l'abonnement à la session en cours, ou le coupe s'il vient d'un autre compte. */
export async function syncPushDevice(userId: string): Promise<void> {
  try {
    const registration = await pushRegistration();
    if (!registration || Notification.permission !== 'granted') return;
    const subscription = await registration.pushManager.getSubscription();
    const owner = readOwner();
    if (owner && owner !== userId) await subscription?.unsubscribe();
    else if (owner || subscription) await subscribe(registration, userId);
  } catch {
    /* hors ligne ou service push injoignable : nouvel essai à la prochaine ouverture */
  }
}

/** Déconnexion : l'appareil ne reçoit plus rien, même si l'API n'a pas pu être prévenue (hors ligne). */
export async function releasePushDevice(): Promise<void> {
  const release = async () => {
    await (await (await pushRegistration())?.pushManager.getSubscription())?.unsubscribe();
  };
  await Promise.race([
    release().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, RELEASE_TIMEOUT_MS)),
  ]);
}
