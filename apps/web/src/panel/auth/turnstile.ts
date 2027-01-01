/**
 * Turnstile (Cloudflare), en mode invisible : vérifie à l'envoi d'une connexion ou d'une création de compte que la demande
 * vient d'un navigateur, sans rien afficher. Chargé sur ces seules pages, et seulement s'il est configuré.
 */
import { useEffect } from 'react';
import { TURNSTILE_HEADER } from '@panel/shared';

/** Cloudflare interdit d'en servir une copie. */
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const TIMEOUT_MS = 15_000;

interface Turnstile {
  render: (container: HTMLElement, options: Record<string, unknown>) => string | undefined;
  remove: (widgetId: string) => void;
}

let siteKey: string | null = null;
let script: Promise<Turnstile> | null = null;

function loadScript(): Promise<Turnstile> {
  script ??= new Promise<Turnstile>((resolve, reject) => {
    const element = document.createElement('script');
    const fail = () => {
      // Bloqué ou hors ligne : nouvel essai à l'envoi suivant.
      script = null;
      element.remove();
      reject(new Error('turnstile'));
    };
    element.src = SCRIPT_URL;
    element.onload = () => {
      const { turnstile } = window as { turnstile?: Turnstile };
      if (turnstile) resolve(turnstile);
      else fail();
    };
    element.onerror = fail;
    document.head.appendChild(element);
  });
  return script;
}

/** À appeler sur une page de connexion : le script est prêt avant l'envoi du formulaire. */
export function useTurnstile(key: string | null | undefined): void {
  useEffect(() => {
    siteKey = key ?? null;
    if (siteKey) loadScript().catch(() => undefined);
  }, [key]);
}

async function requestToken(sitekey: string): Promise<string> {
  const container = document.createElement('div');
  let widget: string | undefined;
  let timer: number | undefined;
  let turnstile: Turnstile | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => reject(new Error('turnstile'));
      timer = window.setTimeout(fail, TIMEOUT_MS);
      loadScript().then((api) => {
        turnstile = api;
        document.body.appendChild(container);
        widget = api.render(container, {
          sitekey,
          retry: 'never',
          callback: resolve,
          'error-callback': fail,
          'timeout-callback': fail,
          'unsupported-callback': fail,
        });
      }, fail);
    });
  } finally {
    window.clearTimeout(timer);
    if (widget) turnstile?.remove(widget);
    container.remove();
  }
}

/** En-tête à joindre à l'envoi. Sans jeton, l'API refuse et donne le message à afficher. */
export async function turnstileHeaders(): Promise<Record<string, string>> {
  if (!siteKey) return {};
  try {
    return { [TURNSTILE_HEADER]: await requestToken(siteKey) };
  } catch {
    return {};
  }
}
