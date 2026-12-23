import type { Bindings } from '../env';
import type { Background } from '../lib/background';
import { decryptJson, encryptJson } from '../lib/crypto';
import { HttpError } from '../lib/http';

/**
 * Cache des réponses École Directe lues par l'interface (notes, cahier de textes, messages…), chiffré en
 * base. École Directe (via le relais) est lent, surtout juste après une connexion où toutes les pages
 * chargent en même temps :
 * - réponse de moins de `ED_CACHE_FRESH_MS` : servie sans appeler École Directe ;
 * - sinon École Directe est appelé ; s'il ne répond pas en `ED_CACHE_WAIT_MS`, ou s'il est en erreur, la
 *   copie (de moins de `ED_CACHE_MAX_AGE_MS`) est servie et l'appel se termine en fond pour la mettre à jour.
 * Toute modification (devoir fait, message archivé…) vide le cache de l'utilisateur.
 */
export const ED_CACHE_FRESH_MS = 60_000;
export const ED_CACHE_WAIT_MS = 1_500;
export const ED_CACHE_MAX_AGE_MS = 7 * 86400_000;
/** Au-delà (réponse chiffrée), la réponse n'est pas mise en cache (limite de taille d'une ligne D1). */
const MAX_ENTRY_CHARS = 512_000;

export interface EdCacheEntry<T> {
  data: T;
  fetchedAt: number;
}

export async function readEdCache<T>(
  env: Bindings,
  userId: string,
  studentId: number,
  key: string,
): Promise<EdCacheEntry<T> | null> {
  return (await readEdCacheKeys<T>(env, userId, studentId, [key])).get(key) ?? null;
}

/** Copies de plusieurs clés, lues en une seule requête (celles qui manquent sont absentes du résultat). */
export async function readEdCacheKeys<T>(
  env: Bindings,
  userId: string,
  studentId: number,
  keys: string[],
): Promise<Map<string, EdCacheEntry<T>>> {
  const { results } = await env.DB.prepare(
    `SELECT key, data_enc, fetched_at FROM ed_cache
     WHERE user_id = ? AND student_id = ? AND key IN (${keys.map(() => '?').join(', ')})`,
  )
    .bind(userId, String(studentId), ...keys)
    .all<{ key: string; data_enc: string; fetched_at: number }>();
  const entries = new Map<string, EdCacheEntry<T>>();
  for (const row of results) {
    if (Date.now() - row.fetched_at > ED_CACHE_MAX_AGE_MS) continue;
    try {
      entries.set(row.key, {
        data: await decryptJson<T>(env, `ed-cache:${userId}`, row.data_enc),
        fetchedAt: row.fetched_at,
      });
    } catch {
      /* copie illisible : comme si elle n'existait pas */
    }
  }
  return entries;
}

/** Réponse de `promise`, ou `null` si elle n'est pas arrivée en `ms`. */
export async function within<T>(promise: Promise<T>, ms: number): Promise<{ data: T } | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([promise.then((data) => ({ data })), slow]);
  } finally {
    clearTimeout(timer);
  }
}

/** Réponse `fresh` de l'établissement, ou la copie s'il tarde (l'appel se termine en fond) ou est en panne. */
export async function freshOrCopy<T>(
  fresh: Promise<T>,
  copy: T,
  background: Background,
): Promise<T> {
  try {
    const answer = await within(fresh, ED_CACHE_WAIT_MS);
    if (answer) return answer.data;
    await background(fresh);
    return copy;
  } catch (err) {
    // Établissement ou relais en panne : la copie vaut mieux qu'une erreur (pas une reconnexion).
    if (err instanceof HttpError && err.status >= 500) return copy;
    throw err;
  }
}

export async function writeEdCache(
  env: Bindings,
  userId: string,
  studentId: number,
  key: string,
  data: unknown,
  /** Condition SQL (sur la même requête, donc atomique) : sinon rien n'est écrit. */
  onlyIf?: { sql: string; binds: unknown[] },
): Promise<void> {
  const enc = await encryptJson(env, `ed-cache:${userId}`, data);
  if (enc.length > MAX_ENTRY_CHARS) return;
  await env.DB.prepare(
    `INSERT INTO ed_cache (user_id, student_id, key, data_enc, fetched_at)
     SELECT ?, ?, ?, ?, ? WHERE ${onlyIf?.sql ?? 'true'}
     ON CONFLICT (user_id, student_id, key) DO UPDATE SET data_enc = excluded.data_enc,
       fetched_at = excluded.fetched_at`,
  )
    .bind(userId, String(studentId), key, enc, Date.now(), ...(onlyIf?.binds ?? []))
    .run();
}

/** Vide le cache d'un utilisateur, ou seulement les clés qui commencent par `prefix`. */
export async function clearEdCache(env: Bindings, userId: string, prefix?: string): Promise<void> {
  if (prefix === undefined) {
    await env.DB.prepare('DELETE FROM ed_cache WHERE user_id = ?').bind(userId).run();
    return;
  }
  await env.DB.prepare('DELETE FROM ed_cache WHERE user_id = ? AND substr(key, 1, ?) = ?')
    .bind(userId, prefix.length, prefix)
    .run();
}
