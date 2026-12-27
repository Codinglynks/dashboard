/**
 * Notifications push de cet appareil : abonnement du navigateur (Web Push), affiché par le service worker
 * (sw/service-worker.ts), ou de l'application Android (Firebase, PushPlugin.kt). L'API l'enregistre pour la session.
 */
import type { PushStatus } from '@panel/shared';
import { api, ApiError } from '../../api';
import { hasNativePush, isNativeApp, PanelPush } from '../native/plugins';
import type { NativePushState } from '../native/plugins';

/** `unsupported` : navigateur sans Web Push, ou application sans Firebase ; `blocked` : notifications refusées dans ses réglages. */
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

async function subscribeApp(userId: string): Promise<void> {
  const { fid, keys } = await PanelPush.subscribe();
  await api.put('/api/push/subscription', { fid, keys });
  writeOwner(userId);
}

/** L'application ne propose les notifications que si l'instance peut aussi les envoyer. */
async function appState(): Promise<NativePushState | null> {
  if (!hasNativePush()) return null;
  const [state, status] = await Promise.all([
    PanelPush.getState(),
    api.get<PushStatus>('/api/push'),
  ]);
  return state.available && status.fcm ? state : null;
}

function appDevice(state: NativePushState | null): PushDevice {
  if (!state) return 'unsupported';
  if (state.notifications === 'denied') return 'blocked';
  return state.subscribed && state.notifications === 'granted' ? 'on' : 'off';
}

async function unsubscribe(): Promise<void> {
  if (isNativeApp()) {
    if (hasNativePush()) await PanelPush.unsubscribe();
    return;
  }
  await (await (await pushRegistration())?.pushManager.getSubscription())?.unsubscribe();
}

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
  if (isNativeApp()) return appDevice(await appState());
  const registration = await pushRegistration();
  if (!registration) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return (await registration.pushManager.getSubscription()) ? 'on' : 'off';
}

async function enableApp(userId: string): Promise<PushDevice> {
  if (!(await appState())) return 'unsupported';
  const state = await PanelPush.requestNotifications();
  if (state.notifications !== 'granted') return appDevice(state);
  try {
    await subscribeApp(userId);
  } catch (err) {
    // Rien ne reste abonné à moitié : ni clé sur l'appareil, ni case cochée.
    await PanelPush.unsubscribe();
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      0,
      'push_subscribe',
      'L’application n’a pas pu s’abonner aux notifications. Vérifiez votre connexion et les services Google Play, puis réessayez.',
    );
  }
  return 'on';
}

/** Demande l'autorisation puis abonne l'appareil. À appeler depuis un clic (exigé par les navigateurs). */
export async function enablePush(userId: string): Promise<PushDevice> {
  if (isNativeApp()) return enableApp(userId);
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
  await unsubscribe();
  return readPushDevice();
}

/** À l'ouverture : rattache l'abonnement à la session en cours, ou le coupe s'il vient d'un autre compte. */
export async function syncPushDevice(userId: string): Promise<void> {
  try {
    if (isNativeApp()) {
      const state = await appState();
      if (state?.notifications !== 'granted') return;
      const appOwner = readOwner();
      if (appOwner && appOwner !== userId) await unsubscribe();
      else if (appOwner || state.subscribed) await subscribeApp(userId);
      return;
    }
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
  await Promise.race([
    unsubscribe().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, RELEASE_TIMEOUT_MS)),
  ]);
}
