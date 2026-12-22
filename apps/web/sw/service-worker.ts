/**
 * Service worker du panel : l'application s'ouvre et reste consultable hors ligne.
 *
 * - Coquille (index, JS, CSS, polices, icônes) enregistrée à l'installation ; la liste des fichiers du build
 *   est injectée par vite.config.ts (`self.__PANEL_PRECACHE__`).
 * - Lectures de l'API : réseau d'abord ; chaque réponse réussie est enregistrée et ressert hors ligne (ou si le
 *   serveur ne répond pas), avec l'en-tête `X-Panel-From-Cache` que lit src/api.ts pour l'indicateur.
 * - Les données enregistrées sont effacées à la déconnexion, quand la session expire ou change de compte.
 *
 * - Notifications push : affichées à leur réception ; les toucher ouvre la page concernée.
 *
 * Construit à part (tsconfig.sw.json, bibliothèque WebWorker) : n'importe que sw/policy.ts et sw/push.ts.
 */
import {
  CACHED_AT_HEADER,
  DATA_CACHE,
  DATA_CACHE_PREFIX,
  DATA_TIMEOUT_MS,
  FROM_CACHE_HEADER,
  LOGOUT_PATH,
  SESSION_PATH,
  SHELL_CACHE_PREFIX,
  SHELL_TIMEOUT_MS,
  isAsset,
  isSessionRefused,
  isStorable,
  mustPurge,
  sessionUserId,
  shouldFallBack,
  strategyFor,
} from './policy';
import type { SessionSnapshot } from './policy';
import { pagePath, readPushMessage } from './push';

declare const self: ServiceWorkerGlobalScope & {
  __PANEL_PRECACHE__?: { build: string; files: string[] };
};

const manifest = self.__PANEL_PRECACHE__ ?? { build: 'dev', files: [] };
const SHELL_CACHE = `${SHELL_CACHE_PREFIX}${manifest.build}`;
/** Page de l'application (routeur côté client) : sert toutes les navigations hors ligne. */
const APP_PAGE = '/';

/** Augmente à chaque effacement des données : une réponse demandée avant n'est plus enregistrée après. */
let dataEpoch = 0;

async function purgeData(): Promise<number> {
  const epoch = ++dataEpoch;
  await caches.delete(DATA_CACHE);
  return epoch;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all([
        cache.add(APP_PAGE),
        ...manifest.files.map(async (file) => {
          const res = await fetchAsset(file);
          // Déploiement en cours de propagation : l'installation échoue et sera retentée.
          if (!usable(res)) throw new Error(`Fichier indisponible : ${file}`);
          await cache.put(file, res);
        }),
      ]);
      // La page se recharge déjà d'elle-même après un déploiement (src/panel/appRefresh.ts).
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        const old =
          (name.startsWith(SHELL_CACHE_PREFIX) && name !== SHELL_CACHE) ||
          (name.startsWith(DATA_CACHE_PREFIX) && name !== DATA_CACHE);
        if (old) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type !== 'clear-data') return;
  event.waitUntil(purgeData().then(() => event.ports[0]?.postMessage({ ok: true })));
});

self.addEventListener('push', (event) => {
  const { title, body, url, tag } = readPushMessage(event.data?.text());
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      lang: 'fr',
      icon: '/icons/icon-192.png',
      // Android : silhouette blanche affichée dans la barre d'état.
      badge: '/icons/badge-96.png',
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data as { url?: string } | null;
  event.waitUntil(openPage(pagePath(data?.url, self.location.origin)));
});

/** Application déjà ouverte : elle change de page elle-même, sans se recharger ; sinon une fenêtre s'ouvre. */
async function openPage(path: string): Promise<void> {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = windows.find((client) => client.visibilityState === 'visible') ?? windows[0];
  if (!open) {
    await self.clients.openWindow(path);
    return;
  }
  await open.focus().catch(() => undefined);
  open.postMessage({ type: 'open-page', path });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const strategy = strategyFor(request.method, url, request.mode, self.location.origin);
  if (strategy === 'shell') event.respondWith(shell(request, event));
  else if (strategy === 'asset') event.respondWith(asset(request));
  else if (strategy === 'data') event.respondWith(data(request, event));
  else if (request.method === 'POST' && url.pathname === LOGOUT_PATH) {
    event.respondWith(
      fetch(request).then(async (res) => {
        if (res.ok) await purgeData();
        return res;
      }),
    );
  }
});

/** Réponse du réseau, ou `null` si elle n'est pas arrivée avant `ms` (elle continue en fond). */
function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

async function shell(request: Request, event: FetchEvent): Promise<Response> {
  let stored: Promise<void> = Promise.resolve();
  const network = fetch(request).then((res) => {
    if (res.ok && !res.redirected) {
      const copy = res.clone();
      stored = caches.open(SHELL_CACHE).then((cache) => cache.put(APP_PAGE, copy));
    }
    return res;
  });
  event.waitUntil(
    network.then(
      () => stored,
      () => undefined,
    ),
  );
  try {
    const res = await within(network, SHELL_TIMEOUT_MS);
    if (res && !shouldFallBack(res.status)) return res;
  } catch {
    /* hors ligne */
  }
  const cached = await caches.match(APP_PAGE, { cacheName: SHELL_CACHE, ignoreVary: true });
  return cached ?? network;
}

function usable(res: Response): boolean {
  return isAsset(res.ok, res.headers.get('Content-Type'));
}

/** Fichier du build ; si le cache du navigateur a gardé une page à sa place, il est redemandé au serveur. */
async function fetchAsset(request: Request | string): Promise<Response> {
  const res = await fetch(request);
  return usable(res) ? res : fetch(request, { cache: 'reload' });
}

async function asset(request: Request): Promise<Response> {
  // `ignoreVary` : les scripts modules envoient `Origin`, absent des requêtes de l’installation.
  const cached = await caches.match(request, { ignoreVary: true });
  if (cached && usable(cached)) return cached;
  const res = await fetchAsset(request);
  if (usable(res)) {
    const cache = await caches.open(SHELL_CACHE);
    await cache.put(request, res.clone());
  }
  return res;
}

async function data(request: Request, event: FetchEvent): Promise<Response> {
  const url = new URL(request.url);
  const epoch = dataEpoch;
  let stored: Promise<void> = Promise.resolve();
  const network = fetch(request).then((res) => {
    // Copie prise avant que la page ne lise la réponse ; enregistrée en fond.
    stored = store(url, res.clone(), epoch);
    return res;
  });
  event.waitUntil(
    network.then(
      () => stored,
      () => undefined,
    ),
  );
  try {
    const res = await within(network, DATA_TIMEOUT_MS);
    if (res === null) {
      // Réseau très lent : la copie enregistrée s'il y en a une, sinon on attend le réseau.
      return (await fromCache(request, 'network')) ?? (await network);
    }
    if (!shouldFallBack(res.status)) return res;
    return (await fromCache(request, 'server')) ?? res;
  } catch (err) {
    const cached = await fromCache(request, 'network');
    if (cached) return cached;
    throw err;
  }
}

/** Enregistre une réponse réussie de l'API ; la session décide si les données en cache restent valables. */
async function store(url: URL, res: Response, epoch: number): Promise<void> {
  if (epoch !== dataEpoch) return;
  if (url.pathname === SESSION_PATH && res.ok) {
    const next = sessionUserId(
      (await res
        .clone()
        .json()
        .catch(() => null)) as SessionSnapshot | null,
    );
    const previous = await cachedSessionUser();
    if (epoch !== dataEpoch) return;
    if (mustPurge(previous, next)) epoch = await purgeData();
    // Personne n'est connecté : rien à garder pour un usage hors ligne.
    if (next === null) return;
  }
  if (isSessionRefused(res.status)) await purgeData();
  if (!isStorable(res.status, res.type)) return;
  const headers = new Headers(res.headers);
  headers.set(CACHED_AT_HEADER, new Date().toISOString());
  const copy = new Response(await res.blob(), {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
  const cache = await caches.open(DATA_CACHE);
  if (epoch !== dataEpoch) return;
  await cache.put(url.href, copy);
}

async function cachedSessionUser(): Promise<string | null | undefined> {
  const cache = await caches.open(DATA_CACHE);
  const res = await cache.match(SESSION_PATH, { ignoreSearch: true, ignoreVary: true });
  if (!res) return undefined;
  try {
    return sessionUserId((await res.json()) as SessionSnapshot | null);
  } catch {
    return undefined;
  }
}

/** Copie enregistrée ; `reason` : réseau injoignable, ou serveur en erreur (relais École Directe…). */
async function fromCache(request: Request, reason: 'network' | 'server'): Promise<Response | null> {
  const cache = await caches.open(DATA_CACHE);
  const res = await cache.match(request, { ignoreVary: true });
  if (!res) return null;
  const headers = new Headers(res.headers);
  headers.set(FROM_CACHE_HEADER, reason);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
