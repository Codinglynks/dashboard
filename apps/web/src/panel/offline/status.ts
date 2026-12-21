/**
 * État de la connexion, partagé par l'indicateur hors ligne, le préchargement et la file d'attente des
 * actions. Il suit `navigator.onLine` et les réponses de l'API : une réponse servie par le service worker
 * depuis son cache (en-tête `X-Panel-From-Cache`) signale que le serveur n'a pas pu être joint.
 */
import { useSyncExternalStore } from 'react';

export interface OfflineState {
  /** Le serveur n'est pas joignable : les données affichées viennent de l'appareil. */
  offline: boolean;
  /** Date d'enregistrement de la plus ancienne donnée affichée depuis le cache (ISO), si connue. */
  cachedAt: string | null;
}

let state: OfflineState = {
  offline: typeof navigator !== 'undefined' && navigator.onLine === false,
  cachedAt: null,
};
const listeners = new Set<() => void>();

function set(next: OfflineState): void {
  if (next.offline === state.offline && next.cachedAt === state.cachedAt) return;
  state = next;
  listeners.forEach((l) => l());
}

export function getOfflineState(): OfflineState {
  return state;
}

export function subscribeOffline(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const CONNECTIVITY_URL = 'https://connectivitycheck.gstatic.com/generate_204';
const CONNECTIVITY_TIMEOUT_MS = 5_000;

/**
 * Vrai si l'appareil accède à Internet. Quand le serveur ou le relais École Directe ne répond pas, on n'est
 * pas « hors ligne » pour autant : ce test fait la différence (réponse opaque, seul le succès compte).
 */
async function hasInternet(): Promise<boolean> {
  if (navigator.onLine === false) return false;
  try {
    await fetch(CONNECTIVITY_URL, {
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(CONNECTIVITY_TIMEOUT_MS),
    });
    return true;
  } catch {
    return false;
  }
}

/** Passe hors ligne seulement si Internet est réellement injoignable (sinon c'est une panne côté serveur). */
async function confirmOffline(cachedAt: string | null): Promise<void> {
  if (await hasInternet()) {
    // Panne du serveur ou du relais École Directe : l'application reste en ligne, l'erreur est affichée.
    set({ offline: false, cachedAt: null });
    return;
  }
  const previous = state.offline ? state.cachedAt : null;
  const oldest = previous && (!cachedAt || previous < cachedAt) ? previous : cachedAt;
  set({ offline: true, cachedAt: oldest });
}

/** Réponse reçue de l'API ; `fromCache` : servie par le service worker, enregistrée à `cachedAt`. */
export function reportResponse(fromCache: boolean, cachedAt: string | null): void {
  if (!fromCache) {
    set({ offline: false, cachedAt: null });
    return;
  }
  void confirmOffline(cachedAt);
}

/** Le serveur n'a pas répondu (et aucune copie n'était enregistrée). */
export function reportNetworkError(): void {
  void confirmOffline(state.cachedAt);
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => set({ offline: true, cachedAt: state.cachedAt }));
  // De retour en ligne : la prochaine réponse de l'API confirme (ou non) que le serveur répond.
  window.addEventListener('online', () => set({ offline: false, cachedAt: null }));
}

export function useOffline(): OfflineState {
  return useSyncExternalStore(subscribeOffline, getOfflineState);
}
