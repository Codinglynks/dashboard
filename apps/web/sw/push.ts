/** Notifications push reçues par le service worker, sans dépendance à son contexte (test/push.test.ts). */
import type { PushMessage } from '@panel/shared';

const FALLBACK: PushMessage = { title: 'Panel', body: 'Vous avez du nouveau.', url: '/' };

/** Contenu reçu ; illisible, une notification générique : le navigateur exige d'en afficher une à chaque envoi. */
export function readPushMessage(text: string | undefined): PushMessage {
  try {
    const data = JSON.parse(text ?? '') as Partial<PushMessage> | null;
    if (!data?.title) return FALLBACK;
    return {
      title: String(data.title),
      body: String(data.body ?? ''),
      url: String(data.url ?? '/'),
      tag: data.tag,
    };
  } catch {
    return FALLBACK;
  }
}

/** Chemin à ouvrir, toujours dans l'application. */
export function pagePath(url: unknown, origin: string): string {
  try {
    const target = new URL(typeof url === 'string' ? url : '/', origin);
    return target.origin === origin ? `${target.pathname}${target.search}${target.hash}` : '/';
  } catch {
    return '/';
  }
}
