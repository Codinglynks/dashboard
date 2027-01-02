import type { Bindings } from '../env';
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
/** Préfixe des réponses Pronote (même table). */
export const PRONOTE_CACHE_PREFIX = 'pronote:';
/** Lectures École Directe ou Pronote par utilisateur (`ed:api:*`, `pronote:api:*`). */
export const SCHOOL_API_LIMIT = { limit: 300, windowSec: 600 };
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
  const row = await env.DB.prepare(
    'SELECT data_enc, fetched_at FROM ed_cache WHERE user_id = ? AND student_id = ? AND key = ?',
  )
    .bind(userId, String(studentId), key)
    .first<{ data_enc: string; fetched_at: number }>();
  if (!row || Date.now() - row.fetched_at > ED_CACHE_MAX_AGE_MS) return null;
  try {
    return {
      data: await decryptJson<T>(env, `ed-cache:${userId}`, row.data_enc),
      fetchedAt: row.fetched_at,
    };
  } catch {
    return null;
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

/**
 * Réponse de l'établissement, ou `copy` s'il tarde, est en panne ou ne peut plus être appelé pour l'instant (429) ;
 * pas s'il demande une reconnexion.
 * `background` laisse l'appel se terminer pour mettre le cache à jour.
 */
export async function freshOrCopy<T>(
  copy: T,
  fresh: Promise<T>,
  background: (p: Promise<unknown>) => Promise<void>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<'slow'>((resolve) => {
    timer = setTimeout(() => resolve('slow'), ED_CACHE_WAIT_MS);
  });
  try {
    const first = await Promise.race([fresh, slow]);
    if (first !== 'slow') return first;
    await background(fresh);
    return copy;
  } catch (err) {
    if (err instanceof HttpError && (err.status === 429 || err.status >= 500)) return copy;
    throw err;
  } finally {
    clearTimeout(timer);
  }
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
