import { PRIVACY_CLIENT_HEADER, type ApiErrorBody } from '@panel/shared';
import { appRefreshHeaders, checkAppRefresh } from './panel/appRefresh';
import { reportNetworkError, reportResponse } from './panel/offline/status';

/**
 * Client HTTP : uniquement des chemins relatifs `/api/...` (même origine, pas de CORS).
 * Le jeton CSRF est lu via /api/auth/csrf (ou /api/auth/session) puis envoyé sur chaque mutation.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public issues?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

let csrfToken: string | null = null;
/** Refus qui changent l'écran affiché (page à valider, panel Admin verrouillé), et non une simple erreur. */
const ACCESS_CODES = ['privacy_not_accepted', 'totp_setup_required', 'admin_locked'] as const;
export type AccessCode = (typeof ACCESS_CODES)[number];
let accessRefusedListener: ((code: AccessCode) => void) | null = null;

/** Appelé quand l'API refuse une requête tant qu'une étape n'est pas validée (voir `ACCESS_CODES`). */
export function onAccessRefused(listener: ((code: AccessCode) => void) | null): void {
  accessRefusedListener = listener;
}

let reauthHandler: (() => Promise<boolean>) | null = null;

/** Redemande le mot de passe quand l'API l'exige (`password_confirmation_required`) ; `true` : la requête est renvoyée. */
export function onReauthRequired(handler: (() => Promise<boolean>) | null): void {
  reauthHandler = handler;
}

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

async function loadCsrf(): Promise<string> {
  if (csrfToken) return csrfToken;
  const res = await fetch('/api/auth/csrf', {
    credentials: 'same-origin',
    headers: appRefreshHeaders(),
  });
  checkAppRefresh(res);
  const body = (await res.json()) as { csrfToken: string };
  csrfToken = body.csrfToken;
  return csrfToken;
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? `http_${res.status}`,
      err?.message ?? 'Une erreur est survenue',
      err?.issues,
    );
  }
  return data as T;
}

function networkErrorMessage(method: string): string {
  if (navigator.onLine !== false) return 'Impossible de joindre le serveur';
  return method === 'GET'
    ? 'Vous êtes hors ligne et ces données n’ont pas encore été enregistrées sur cet appareil.'
    : 'Vous êtes hors ligne : réessayez une fois la connexion rétablie.';
}

/** Lectures refusées faute de place (503 avec `Retry-After`, ex. Pronote occupé) : quelques nouveaux essais. */
const BUSY_RETRIES = 3;

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  retry = true,
  busyRetries = BUSY_RETRIES,
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  // Ce client sait afficher la page d'acceptation de la politique de confidentialité.
  const headers: Record<string, string> = {
    Accept: 'application/json',
    [PRIVACY_CLIENT_HEADER]: '1',
    ...appRefreshHeaders(),
    ...extraHeaders,
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = await loadCsrf();
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    reportNetworkError();
    throw new ApiError(0, 'network', networkErrorMessage(method));
  }
  checkAppRefresh(res);
  // Réponse servie par le service worker depuis son cache (sw/service-worker.ts) : `network` quand le
  // serveur n'a pas pu être joint ; `server` quand il a répondu par une erreur (rien à signaler).
  const fromCache = res.headers.get('X-Panel-From-Cache');
  if (fromCache !== 'server') {
    reportResponse(fromCache === 'network', res.headers.get('X-Panel-Cached-At'));
  }
  try {
    const data = await parse<T>(res);
    if (fromCache && data && typeof data === 'object') savedResponses.add(data);
    return data;
  } catch (err) {
    // Jeton CSRF périmé (session renouvelée dans un autre onglet) : un seul nouvel essai.
    if (retry && err instanceof ApiError && err.status === 403 && err.code === 'csrf') {
      csrfToken = null;
      return request<T>(method, path, body, false, busyRetries, extraHeaders);
    }
    if (
      err instanceof ApiError &&
      err.code === 'password_confirmation_required' &&
      (await reauthHandler?.())
    ) {
      return request<T>(method, path, body);
    }
    const retryAfter = Number(res.headers.get('Retry-After'));
    if (
      method === 'GET' &&
      busyRetries > 0 &&
      err instanceof ApiError &&
      err.status === 503 &&
      retryAfter > 0
    ) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(retryAfter, 10) * 1000));
      return request<T>(method, path, body, retry, busyRetries - 1);
    }
    if (err instanceof ApiError && err.status === 403) {
      const { code } = err;
      const refused = ACCESS_CODES.find((c) => c === code);
      if (refused) accessRefusedListener?.(refused);
    }
    throw err;
  }
}

/** Réponses servies par le service worker : enregistrées plus tôt, peut-être dépassées. */
const savedResponses = new WeakSet<object>();
export const isSavedResponse = (data: object): boolean => savedResponses.has(data);

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}, headers?: Record<string, string>) =>
    request<T>('POST', path, body, true, BUSY_RETRIES, headers),
  put: <T>(path: string, body: unknown = {}) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown = {}) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
};

/** Vrai si la requête n'a pas pu partir faute de connexion (rien n'a été fait côté serveur). */
export function isOfflineError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 0 && err.code === 'network';
}

/** Vrai si l'action peut être renvoyée telle quelle plus tard : pas de connexion, ou limite de requêtes atteinte. */
export function canRetryLater(err: unknown): boolean {
  return isOfflineError(err) || (err instanceof ApiError && err.status === 429);
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.issues?.length) return err.issues.map((i) => i.message).join(' · ');
    return err.message;
  }
  return 'Une erreur est survenue';
}
