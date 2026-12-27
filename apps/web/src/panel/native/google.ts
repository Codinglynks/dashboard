/**
 * Google refuse ses pages dans une WebView : dans l'application, Google se rattache sur le site, ouvert dans le
 * navigateur et déjà connecté au même compte (FromAppPage.tsx).
 */
import { useEffect } from 'react';
import { App } from '@capacitor/app';
import type { GoogleFeature } from '@panel/shared';
import { api } from '../../api';
import { isNativeApp, PanelApp } from './plugins';

export const GOOGLE_LOGIN_ON_SITE =
  'La connexion avec Google n’est pas disponible dans l’application. Connectez-vous d’une autre façon.';

export const GOOGLE_LINK_ON_SITE =
  'Panel s’ouvre dans votre navigateur, déjà connecté à votre compte\u00a0: connectez-y Google, puis revenez ici.';

/** Autorise une fonctionnalité : page de Google sur le site, Paramètres › Connexions du site dans l'application. */
export async function connectGoogle(feature: GoogleFeature): Promise<void> {
  if (isNativeApp()) {
    const { token } = await api.post<{ token: string }>('/api/auth/web-handoff');
    // Dans le fragment : il n'est jamais envoyé avec l'adresse, donc absent des journaux de requêtes.
    await PanelApp.openInBrowser({ url: `${window.location.origin}/from-app#${token}` });
    return;
  }
  const { url } = await api.post<{ url: string }>('/api/google/connect', { feature });
  window.location.assign(url);
}

/** De retour du navigateur, relit ce qui vient d'y être connecté. */
export function useReloadOnReturn(reload: () => Promise<void>): void {
  useEffect(() => {
    if (!isNativeApp()) return;
    const resume = App.addListener('resume', () => void reload());
    return () => void resume.then((handle) => handle.remove());
  }, [reload]);
}
