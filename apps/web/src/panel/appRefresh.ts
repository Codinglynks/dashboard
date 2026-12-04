import { useEffect } from 'react';
import { PRIVACY_CLIENT_HEADER } from '@panel/shared';

declare const __BUILD_ID__: string;

const INTERVAL = 60_000;
const GUARD_KEY = 'panel-refresh-guard';
const GUARD_DELAY = 30_000;

async function readJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { [PRIVACY_CLIENT_HEADER]: '1' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Recharge la page, sauf si on vient déjà de le faire (cache périmé : évite une boucle). */
function reload(target: string): void {
  try {
    const last = JSON.parse(sessionStorage.getItem(GUARD_KEY) ?? 'null') as {
      target: string;
      at: number;
    } | null;
    if (last?.target === target && Date.now() - last.at < GUARD_DELAY) return;
    sessionStorage.setItem(GUARD_KEY, JSON.stringify({ target, at: Date.now() }));
  } catch {
    /* stockage indisponible : on recharge quand même */
  }
  window.location.reload();
}

/**
 * Recharge la page quand l'application est mise à jour (nouveau déploiement : /version.json change) ou quand
 * un admin envoie un ordre de rechargement (/api/app/refresh). Vérifié toutes les minutes, au retour sur
 * l'onglet et à la reconnexion, quelle que soit la page (connexion comprise).
 */
export function useAppRefresh(): void {
  useEffect(() => {
    if (import.meta.env.DEV) return;
    let token: string | null = null;
    let stopped = false;

    const check = async () => {
      const [version, refresh] = await Promise.all([
        readJson<{ build: string }>('/version.json'),
        readJson<{ token: string }>('/api/app/refresh'),
      ]);
      if (stopped) return;
      if (version?.build && version.build !== __BUILD_ID__) return reload(`build:${version.build}`);
      if (!refresh?.token) return;
      if (token === null) token = refresh.token;
      else if (refresh.token !== token) reload(`token:${refresh.token}`);
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    void check();
    const timer = window.setInterval(onVisible, INTERVAL);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, []);
}
