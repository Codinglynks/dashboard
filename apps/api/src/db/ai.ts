import {
  AI_KEYLESS_PROVIDER,
  type AiKeyedProvider,
  type AiProvider,
  type AiSettings,
  type AiStatus,
} from '@panel/shared';
import type { Bindings } from '../env';
import { decryptJson, encryptJson } from '../lib/crypto';
import { nowIso } from '../lib/http';

interface AiRow {
  provider: AiKeyedProvider;
  model: string;
  key_enc: string;
  status: AiStatus;
}

/** IA reliée et sa clé déchiffrée : la clé ne sort jamais du Worker, sauf vers le fournisseur. */
export interface AiAccess extends AiSettings {
  provider: AiKeyedProvider;
  apiKey: string;
}

export const aiContext = (userId: string) => `ai:${userId}`;

export async function getAiSettings(db: D1Database, userId: string): Promise<AiSettings | null> {
  return db
    .prepare('SELECT provider, model, status FROM ai_settings WHERE user_id = ?')
    .bind(userId)
    .first<AiSettings>();
}

/** IA que l'API peut appeler : null sans IA, ou avec l'IA sans clé. */
export async function getAiAccess(env: Bindings, userId: string): Promise<AiAccess | null> {
  const row = await env.DB.prepare(
    'SELECT provider, model, key_enc, status FROM ai_settings WHERE user_id = ? AND provider <> ?',
  )
    .bind(userId, AI_KEYLESS_PROVIDER)
    .first<AiRow>();
  if (!row) return null;
  const { apiKey } = await decryptJson<{ apiKey: string }>(env, aiContext(userId), row.key_enc);
  return { provider: row.provider, model: row.model, status: row.status, apiKey };
}

/** `apiKey` vide : IA sans clé. */
export async function saveAiSettings(
  env: Bindings,
  userId: string,
  s: { provider: AiProvider; model: string; apiKey: string },
): Promise<void> {
  const keyEnc = await encryptJson(env, aiContext(userId), { apiKey: s.apiKey });
  await env.DB.prepare(
    `INSERT INTO ai_settings (user_id, provider, model, key_enc, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET provider = excluded.provider, model = excluded.model,
       key_enc = excluded.key_enc, status = 'ok', next_run_at = 0, updated_at = excluded.updated_at`,
  )
    .bind(userId, s.provider, s.model, keyEnc, nowIso())
    .run();
}

export async function setAiModel(db: D1Database, userId: string, model: string): Promise<void> {
  await db
    .prepare('UPDATE ai_settings SET model = ?, next_run_at = 0, updated_at = ? WHERE user_id = ?')
    .bind(model, nowIso(), userId)
    .run();
}

/** Retire l'IA, sa clé et ses avis ; « Pas de réponse à donner » est conservé. */
export async function deleteAiSettings(db: D1Database, userId: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM ai_settings WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM gmail_replies WHERE user_id = ? AND dismissed = 0').bind(userId),
    db
      .prepare(
        `UPDATE gmail_replies SET analyzed = 0, needs_reply = NULL, minutes = NULL, due_date = NULL
         WHERE user_id = ?`,
      )
      .bind(userId),
  ]);
}

/** Qui appelle l'IA : l'API avec la clé de l'utilisateur, ou son navigateur sans clé. */
export type AnalysisBy = 'api' | 'browser';

/** IA reliée, clé valide et aucune analyse en cours ni en pause. */
const ready = (by: AnalysisBy) =>
  `status <> 'invalid_key' AND next_run_at <= ?
   AND provider ${by === 'browser' ? '=' : '<>'} '${AI_KEYLESS_PROVIDER}'`;

/** Qui doit analyser les mails maintenant ; null : personne. */
export async function analysisBy(db: D1Database, userId: string): Promise<AnalysisBy | null> {
  const row = await db
    .prepare(
      `SELECT provider FROM ai_settings
       WHERE user_id = ? AND status <> 'invalid_key' AND next_run_at <= ?`,
    )
    .bind(userId, Date.now())
    .first<{ provider: AiProvider }>();
  if (!row) return null;
  return row.provider === AI_KEYLESS_PROVIDER ? 'browser' : 'api';
}

/** Réserve l'analyse pendant `ms` : le cron et les pages ouvertes n'analysent jamais les mêmes mails. */
export async function claimAnalysis(
  db: D1Database,
  userId: string,
  by: AnalysisBy,
  ms: number,
): Promise<boolean> {
  const now = Date.now();
  const res = await db
    .prepare(
      `UPDATE ai_settings SET next_run_at = ?, last_run_at = ? WHERE user_id = ? AND ${ready(by)}`,
    )
    .bind(now + ms, now, userId, now)
    .run();
  return res.meta.changes > 0;
}

/** Fin d'une analyse. `pauseMs` : délai avant la suivante. */
export async function finishAnalysis(
  db: D1Database,
  userId: string,
  status: AiStatus | null,
  pauseMs = 0,
): Promise<void> {
  await db
    .prepare(
      'UPDATE ai_settings SET status = COALESCE(?, status), next_run_at = ? WHERE user_id = ?',
    )
    .bind(status, pauseMs ? Date.now() + pauseMs : 0, userId)
    .run();
}

/** Utilisateur dont la dernière analyse par l'API est la plus ancienne. */
export async function nextToAnalyze(db: D1Database): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT a.user_id AS user_id FROM ai_settings a
         JOIN users u ON u.id = a.user_id AND u.active = 1
        WHERE ${ready('api')} ORDER BY a.last_run_at LIMIT 1`,
    )
    .bind(Date.now())
    .first<{ user_id: string }>();
  return row?.user_id ?? null;
}
