import { useEffect } from 'react';
import {
  APP_BUILD_HEADER,
  APP_NEED_REFRESH_HEADER,
  APP_REFRESH_TOKEN_HEADER,
  PRIVACY_CLIENT_HEADER,
} from '@panel/shared';
import { isNativeApp } from './native/plugins';

declare const __BUILD_ID__: string;

// Filet de sécurité quand l'application ne fait aucune requête (onglet ouvert mais inactif).
const INTERVAL = 5 * 60_000;
const GUARD_KEY = 'panel-refresh-guard';
const GUARD_DELAY = 30_000;

// Jeton de rechargement vu à la première réponse du serveur.
let refreshToken: string | null = null;

/**
 * En-têtes à joindre à chaque requête /api/* : le serveur y répond en disant si la page est périmée.
 * L'application Android a ses propres mises à jour (APK) : elle n'annonce pas son build, donc un déploiement du site
 * ne la recharge pas. L'ordre de rechargement d'un admin, lui, vaut aussi pour elle.
 */
export function appRefreshHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!isNativeApp()) headers[APP_BUILD_HEADER] = __BUILD_ID__;
  if (refreshToken) headers[APP_REFRESH_TOKEN_HEADER] = refreshToken;
  return headers;
}

/** Recharge la page, sauf si on vient déjà de le faire (cache périmé : évite une boucle). */
function reload(): void {
  try {
    const last = Number(sessionStorage.getItem(GUARD_KEY));
    if (Date.now() - last < GUARD_DELAY) return;
    sessionStorage.setItem(GUARD_KEY, String(Date.now()));
  } catch {
    /* stockage indisponible : on recharge quand même */
  }
  window.location.reload();
}

/**
 * Lu sur chaque réponse de l'API : recharge aussitôt la page si le serveur le demande (nouveau déploiement
 * ou ordre de rechargement d'un admin). Les réponses servies par le service worker sont ignorées.
 */
export function checkAppRefresh(res: Response): void {
  if (res.headers.has('X-Panel-From-Cache')) return;
  const token = res.headers.get(APP_REFRESH_TOKEN_HEADER);
  if (token && refreshToken === null) refreshToken = token;
  if (res.headers.get(APP_NEED_REFRESH_HEADER) === '1' || (token && token !== refreshToken)) {
    reload();
  }
}

/** Requête minimale, seulement quand l'application est restée sans échanger avec le serveur. */
async function ping(): Promise<void> {
  try {
    const res = await fetch('/api/app/refresh', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { [PRIVACY_CLIENT_HEADER]: '1', ...appRefreshHeaders() },
    });
    checkAppRefresh(res);
  } catch {
    /* hors ligne : on réessaiera */
  }
}

/**
 * Chaque réponse de l'API dit déjà si la page doit être rechargée (`checkAppRefresh`, appelé par src/api.ts).
 * Ce hook ne vérifie de lui-même qu'au démarrage, au retour sur l'onglet, à la reconnexion et toutes les
 * 5 minutes, quelle que soit la page (connexion comprise).
 */
export function useAppRefresh(): void {
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void ping();
    };
    void ping();
    const timer = window.setInterval(onVisible, INTERVAL);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, []);
}
