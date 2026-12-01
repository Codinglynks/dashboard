/**
 * Enregistrement du service worker (sw/service-worker.ts, construit en /sw.js) : l'application s'ouvre et
 * reste consultable hors ligne. Seulement en production (le serveur de développement de Vite n'en sert pas).
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err: unknown) => console.error(err));
  });
}

/** Efface les données enregistrées pour la consultation hors ligne (déconnexion). */
export async function clearOfflineData(): Promise<void> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return;
  await new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(resolve, 2000);
    channel.port1.onmessage = () => {
      window.clearTimeout(timer);
      resolve();
    };
    worker.postMessage({ type: 'clear-data' }, [channel.port2]);
  });
}
