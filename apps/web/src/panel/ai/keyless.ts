/**
 * IA gratuite et sans clé d'OVHcloud, appelée directement par le navigateur : l'accès est limité par adresse IP, il ne
 * peut donc pas passer par l'API de Panel, commune à tous. Ni cookie, ni référent, ni donnée de compte n'est transmis.
 */
import { AI_KEYLESS_MODEL, type AiMessage } from '@panel/shared';

const KEYLESS_URL = 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions';
const TIMEOUT_MS = 30_000;
/** Deux requêtes par minute et par adresse IP, avec une marge. */
const PER_MINUTE = 2;
const MINUTE_MS = 62_000;

const MESSAGES = {
  quota: 'La limite de l’IA gratuite est atteinte. Réessayez dans une minute.',
  unavailable: 'OVHcloud ne répond pas. Réessayez plus tard.',
  bad_output: 'L’IA n’a pas donné de réponse utilisable.',
};

export class KeylessError extends Error {
  constructor(public code: keyof typeof MESSAGES) {
    super(MESSAGES[code]);
  }
}

let turns: number[] = [];

/** Attend que la limite par minute permette une requête de plus ; faux si `signal` interrompt l'attente. */
export async function keylessTurn(signal?: AbortSignal): Promise<boolean> {
  for (;;) {
    if (signal?.aborted) return false;
    const now = Date.now();
    turns = turns.filter((t) => t > now - MINUTE_MS);
    if (turns.length < PER_MINUTE) {
      turns.push(now);
      return true;
    }
    const wait = turns[0]! + MINUTE_MS - now;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, wait);
      signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

/** Réponse JSON de l'IA, à vérifier par l'appelant. Attendre d'abord son tour (`keylessTurn`). */
export async function askKeyless(messages: AiMessage[]): Promise<unknown> {
  let res: Response;
  let data: { choices?: { finish_reason?: string; message?: { content?: string | null } }[] };
  try {
    res = await fetch(KEYLESS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      body: JSON.stringify({
        model: AI_KEYLESS_MODEL,
        messages,
        // Le raisonnement épuiserait à lui seul les 500 jetons accordés sans clé.
        reasoning_effort: 'none',
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 429) throw new KeylessError('quota');
    if (!res.ok) throw new KeylessError('unavailable');
    data = await res.json();
  } catch (err) {
    throw err instanceof KeylessError ? err : new KeylessError('unavailable');
  }
  const choice = data.choices?.[0];
  try {
    if (choice?.finish_reason === 'stop') return JSON.parse(choice.message?.content ?? '');
  } catch {
    /* JSON incomplet */
  }
  throw new KeylessError('bad_output');
}
