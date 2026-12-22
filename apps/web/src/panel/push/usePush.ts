import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { syncPushDevice } from './device';

/** Garde l'appareil abonné aux notifications du compte connecté. */
export function usePushSync(userId: string): void {
  useEffect(() => void syncPushDevice(userId), [userId]);
}

/** Notification touchée alors que l'application est déjà ouverte : le service worker lui donne la page à afficher. */
export function usePushNavigation(): void {
  const navigate = useNavigate();
  useEffect(() => {
    const worker = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    if (!worker) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; path?: string } | null;
      if (data?.type === 'open-page' && data.path) navigate(data.path);
    };
    worker.addEventListener('message', onMessage);
    return () => worker.removeEventListener('message', onMessage);
  }, [navigate]);
}
