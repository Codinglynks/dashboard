import type { Bindings } from '../env';
import { aiContext } from '../db/ai';
import { goalContext } from '../db/grade-goals';
import { pushContext } from '../db/push';
import { identityContext, type IdentityRow } from '../db/users';
import { currentKeyPrefix, decryptJson, encryptJson } from '../lib/crypto';
import { type EdIdentityData, edSubject, gradeContext } from './ed';
import { pronoteContext } from './pronote';
import { VAPID_CONTEXT, VAPID_KEY } from './push';

/** Lignes traitées par table et par passage (temps de calcul limité d'un Worker). */
const BATCH = 200;

/** Valeurs durables : le reste (caches, sessions Pronote, étapes de connexion) expire de lui-même. */
const TABLES = [
  { table: 'pronote_accounts', column: 'data_enc', context: pronoteContext },
  { table: 'ai_settings', column: 'key_enc', context: aiContext },
  { table: 'ed_grades', column: 'data_enc', context: gradeContext },
  { table: 'grade_goals', column: 'data_enc', context: goalContext },
  { table: 'push_subscriptions', column: 'data_enc', context: pushContext },
] as const;

/**
 * Rechiffre avec la clé en cours ce qui l'a été avec une ancienne clé ou un ancien format. L'écriture ne passe que
 * si la valeur n'a pas changé entre-temps ; une valeur illisible est laissée telle quelle.
 * Retourne le nombre de lignes rechiffrées et de lignes illisibles.
 */
export async function reencrypt(env: Bindings): Promise<{ done: number; unreadable: number }> {
  const upToDate = `${await currentKeyPrefix(env)}%`;
  const statements: D1PreparedStatement[] = [];
  let unreadable = 0;

  const identities = await env.DB.prepare(
    `SELECT * FROM identities WHERE data_enc IS NOT NULL AND (data_enc NOT LIKE ?
        OR (provider = 'ecoledirecte' AND instr(provider_subject, ':') = 0))
      ORDER BY random() LIMIT ?`,
  )
    .bind(upToDate, BATCH)
    .all<IdentityRow>();
  for (const row of identities.results) {
    try {
      const data = await decryptJson<unknown>(env, identityContext(row), row.data_enc!);
      let subject = row.provider_subject;
      if (row.provider === 'ecoledirecte' && !subject.includes(':')) {
        const { accountId, accountType } = data as EdIdentityData;
        subject = edSubject({ id: accountId, accountType });
      }
      statements.push(
        env.DB.prepare(
          'UPDATE OR IGNORE identities SET data_enc = ?, provider_subject = ? WHERE id = ? AND data_enc = ?',
        ).bind(await encryptJson(env, identityContext(row), data), subject, row.id, row.data_enc),
      );
    } catch {
      unreadable++;
    }
  }

  for (const { table, column, context } of TABLES) {
    const rows = await env.DB.prepare(
      `SELECT rowid AS row, user_id, ${column} AS enc FROM ${table} WHERE ${column} NOT LIKE ?
        ORDER BY random() LIMIT ?`,
    )
      .bind(upToDate, BATCH)
      .all<{ row: number; user_id: string; enc: string }>();
    for (const { row, user_id, enc } of rows.results) {
      try {
        const next = await encryptJson(
          env,
          context(user_id),
          await decryptJson<unknown>(env, context(user_id), enc),
        );
        statements.push(
          env.DB.prepare(
            `UPDATE ${table} SET ${column} = ? WHERE rowid = ? AND ${column} = ?`,
          ).bind(next, row, enc),
        );
      } catch {
        unreadable++;
      }
    }
  }

  // Clés VAPID : perdues, tous les appareils devraient se réabonner.
  const vapid = await env.DB.prepare(
    'SELECT value FROM app_state WHERE key = ? AND value NOT LIKE ?',
  )
    .bind(VAPID_KEY, upToDate)
    .first<{ value: string }>();
  if (vapid) {
    try {
      const keys = await decryptJson<unknown>(env, VAPID_CONTEXT, vapid.value);
      statements.push(
        env.DB.prepare('UPDATE app_state SET value = ? WHERE key = ? AND value = ?').bind(
          await encryptJson(env, VAPID_CONTEXT, keys),
          VAPID_KEY,
          vapid.value,
        ),
      );
    } catch {
      unreadable++;
    }
  }

  for (let i = 0; i < statements.length; i += 40) {
    await env.DB.batch(statements.slice(i, i + 40));
  }
  return { done: statements.length, unreadable };
}
