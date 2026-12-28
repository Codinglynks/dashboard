import { useCallback, useEffect, useState } from 'react';
import type { ReleaseResponse } from '@panel/shared';
import { api } from '../../api';

/** Dernière release publiée, relue au retour sur l'application. */
export function useRelease() {
  const [data, setData] = useState<ReleaseResponse | null>(null);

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

  const release = data?.release ?? null;
  return {
    release,
    version: release?.version ?? null,
    unread: data?.unread ?? false,
    markSeen,
  };
}
