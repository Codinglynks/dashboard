import { useCallback, useEffect, useState } from 'react';
import type { ReleaseResponse } from '@panel/shared';
import { api } from '../../api';
import { isNativeApp, PanelUpdate } from '../native/plugins';
import { includesRelease } from '../native/update';

/**
 * Dernière release publiée, relue au retour sur l'application. Dans l'application Android, elle n'est annoncée qu'une
 * fois l'APK mis à jour ; `version` est alors celle de l'APK.
 */
export function useRelease() {
  const [data, setData] = useState<ReleaseResponse | null>(null);
  const [installed, setInstalled] = useState<string | null>(null);

  useEffect(() => {
    if (!isNativeApp()) return;
    // Installer un APK ferme l'application : cette version ne change pas pendant qu'elle est ouverte.
    void PanelUpdate.getState().then((state) => setInstalled(state.installed));
  }, []);

  useEffect(() => {
    const load = () =>
      api
        .get<ReleaseResponse>('/api/app/release')
        .then(setData)
        // Hors ligne ou serveur injoignable : on garde ce qui est connu.
        .catch(() => undefined);
    void load();
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const markSeen = useCallback((tag: string) => {
    setData((d) => d && { ...d, unread: false });
    void api.post('/api/app/release/seen', { tag }).catch(() => undefined);
  }, []);

  const latest = data?.release ?? null;
  if (!isNativeApp()) {
    return {
      release: latest,
      version: latest?.version ?? null,
      unread: data?.unread ?? false,
      markSeen,
    };
  }
  const release = latest && installed && includesRelease(installed, latest.version) ? latest : null;
  return {
    release,
    version: installed && installed.replace(/[+-].*$/, ''),
    unread: release !== null && (data?.unread ?? false),
    markSeen,
  };
}
