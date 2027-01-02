/**
 * Règles du service worker (sw/service-worker.ts), sans dépendance au contexte du worker : testées dans
 * test/offline-policy.test.ts.
 *
 * - `shell` : navigation dans l'application ; réseau d'abord, repli sur la page enregistrée (`/`).
 * - `asset` : fichiers du build et de public/ ; cache d'abord (noms versionnés ou fichiers stables).
 * - `data` : lectures de l'API ; réseau d'abord, repli sur la dernière réponse enregistrée.
 * - `network` : jamais mis en cache (mutations, jeton CSRF, ordre de rechargement, corps des mails…).
 */
export type Strategy = 'shell' | 'asset' | 'data' | 'network';

/** Préfixe des caches de données ; changer le numéro efface ce que les versions précédentes ont enregistré. */
export const DATA_CACHE_PREFIX = 'panel-data-';
/** Cache des données de l'API (vidé à la déconnexion et au changement de compte). */
export const DATA_CACHE = `${DATA_CACHE_PREFIX}v2`;
/** Préfixe des caches de la coquille, un par build. */
export const SHELL_CACHE_PREFIX = 'panel-shell-';

/** En-têtes ajoutés aux réponses enregistrées / servies depuis le cache. */
export const CACHED_AT_HEADER = 'X-Panel-Cached-At';
export const FROM_CACHE_HEADER = 'X-Panel-From-Cache';

/** Délai au-delà duquel une lecture de l'API est servie depuis le cache (le réseau continue en fond). */
export const DATA_TIMEOUT_MS = 10_000;
/** Même chose pour la page de l'application (réseau très lent : on affiche la coquille enregistrée). */
export const SHELL_TIMEOUT_MS = 4_000;

/** Lectures de l'API jamais enregistrées. */
const NEVER_CACHED: RegExp[] = [
  /^\/api\/auth\/csrf$/,
  // Ordre de rechargement : doit refléter le serveur, jamais une copie.
  /^\/api\/app\/refresh$/,
  // Version publiée : « déjà vue » change dès la fermeture des patch notes.
  /^\/api\/app\/release$/,
  // Le contenu des mails Gmail (texte, pièces jointes, images) est lu à la demande et jamais stocké
  // (voir apps/api/src/routes/gmail.ts) : seule la liste des conversations l'est.
  /^\/api\/gmail\/(threads|messages)\/./,
  /^\/api\/gmail\/image$/,
  // Fichiers téléchargés (bulletins, pièces jointes) : jamais gardés en clair sur l'appareil.
  /^\/api\/(ecoledirecte|pronote)\/files\//,
  // IA reliée : état et liste des modèles lus en direct.
  /^\/api\/ai(\/|$)/,
  // Temps libre avant un contrôle : lu en direct, une copie ferait proposer des heures déjà prises.
  /^\/api\/revision\/availability$/,
  // Notifications : clé du serveur et alertes choisies, lues en direct.
  /^\/api\/push$/,
  // Appareils de confiance : un appareil retiré ne doit pas réapparaître depuis une copie.
  /^\/api\/account\/trusted-devices$/,
  // Administration : comptes, adresses IP et journaux.
  /^\/api\/admin\//,
  // Connexion Google (redirections OAuth) et liens d'invitation.
  /^\/api\/auth\/google\//,
  /^\/api\/auth\/invitation\//,
];

/** Fichiers statiques servis depuis le cache (le reste de public/ suit la même règle). */
const ASSET_PATH =
  /^\/(assets\/|fonts\/|icons\/|favicon\.svg$|manifest\.json$)|\.(js|css|woff2?|png|svg|ico|webp)$/;

export function strategyFor(method: string, url: URL, mode: string, origin: string): Strategy {
  if (method !== 'GET' || url.origin !== origin) return 'network';
  const path = url.pathname;
  if (path === '/sw.js' || path === '/version.json') return 'network';
  if (path === '/api' || path.startsWith('/api/')) {
    if (mode === 'navigate') return 'network';
    return NEVER_CACHED.some((re) => re.test(path)) ? 'network' : 'data';
  }
  if (mode === 'navigate') return 'shell';
  if (ASSET_PATH.test(path)) return 'asset';
  return 'network';
}

/** Réponse de l'API qui peut remplacer l'original hors ligne (les erreurs ne sont jamais enregistrées). */
export function isStorable(status: number, type: string): boolean {
  return status === 200 && (type === 'basic' || type === 'default');
}

/** Fichier du build utilisable : index.html renvoyé à la place d'un fichier absent n'en est pas un. */
export function isAsset(ok: boolean, contentType: string | null): boolean {
  return ok && !contentType?.startsWith('text/html');
}

/** Session refusée par le serveur (expirée, fermée, compte désactivé) : les données enregistrées sont effacées. */
export function isSessionRefused(status: number): boolean {
  return status === 401;
}

/** Le serveur ne répond pas utilement : la copie enregistrée est préférable (relais, panne, limite atteinte). */
export function shouldFallBack(status: number): boolean {
  return status === 429 || status >= 500;
}

export interface SessionSnapshot {
  authenticated?: boolean;
  user?: { id?: string } | null;
}

/** Identifiant du compte d'une réponse `/api/auth/session` (null : personne n'est connecté). */
export function sessionUserId(body: SessionSnapshot | null): string | null {
  if (!body?.authenticated) return null;
  return body.user?.id ?? null;
}

/**
 * Les données enregistrées doivent être effacées : déconnexion, session expirée ou autre compte.
 * `previous` est le compte des données en cache (undefined : rien d'enregistré).
 */
export function mustPurge(previous: string | null | undefined, next: string | null): boolean {
  if (next === null) return true;
  return previous !== undefined && previous !== null && previous !== next;
}

export const SESSION_PATH = '/api/auth/session';
export const LOGOUT_PATH = '/api/auth/logout';
