import type { Bindings } from '../env';
import { setSyncState } from '../db/sync';
import { getIdentity } from '../db/users';
import { googleEnabled } from '../lib/google-config';
import { featuresOf, readGoogleData } from '../integrations/google/tokens';
import { writeLog } from '../lib/logger';
import { EdSyncError, syncEcoleDirecte } from './ed';
import { syncGmail } from './gmail-sync';

/** Les crons déclarés dans wrangler.toml (UTC). */
export const CRON_GMAIL = '*/15 * * * *';
export const CRON_ED = '7,37 * * * *';
export const CRON_CLEANUP = '30 3 * * *';

function batchSize(env: Bindings): number {
  const n = Number(env.SYNC_BATCH_SIZE ?? '3');
  return Number.isInteger(n) && n > 0 ? Math.min(n, 20) : 3;
}

/**
 * Utilisateurs actifs les moins récemment synchronisés pour une source : rotation équitable
 * qui borne le nombre de sous-requêtes par exécution (limite du plan gratuit : 50).
 */
async function pickUsers(
  env: Bindings,
  provider: 'ecoledirecte' | 'google',
  kind: 'ecoledirecte' | 'gmail',
): Promise<string[]> {
  const rows = await env.DB.prepare(
    `SELECT i.user_id AS user_id
       FROM identities i
       JOIN users u ON u.id = i.user_id AND u.active = 1
       LEFT JOIN sync_state s ON s.user_id = i.user_id AND s.kind = ?
      WHERE i.provider = ? AND i.provider_subject NOT LIKE 'browser:%'
      ORDER BY s.last_sync_at IS NOT NULL, s.last_sync_at
      LIMIT ?`,
  )
    .bind(kind, provider, batchSize(env))
    .all<{ user_id: string }>();
  return rows.results.map((r) => r.user_id);
}

export async function runEdSync(env: Bindings): Promise<void> {
  for (const userId of await pickUsers(env, 'ecoledirecte', 'ecoledirecte')) {
    try {
      await syncEcoleDirecte(env, userId);
    } catch (err) {
      if (err instanceof EdSyncError) {
        // Fait tourner la file (last_sync_at mis à jour) sans retenter en boucle.
        if (err.code === 'reauth_required' || err.code === 'student_required') {
          await setSyncState(env.DB, userId, 'ecoledirecte', { status: 'error', error: err.code });
        }
      } else {
        await writeLog(env.DB, {
          level: 'error',
          category: 'sync',
          event: 'ed_sync_crash',
          userId,
          detail: { name: err instanceof Error ? err.name : 'unknown' },
        });
      }
    }
  }
}

export async function runGmailSync(env: Bindings): Promise<void> {
  if (!googleEnabled(env)) return; // intégration Google omise : ignorée
  for (const userId of await pickUsers(env, 'google', 'gmail')) {
    try {
      const identity = await getIdentity(env.DB, userId, 'google');
      const data = identity ? await readGoogleData(env, identity) : null;
      if (!data || !featuresOf(data).gmail) {
        // Gmail non activé : on fait tourner la file sans appel réseau.
        await setSyncState(env.DB, userId, 'gmail', { status: 'ok', error: 'not_enabled' });
        continue;
      }
      await syncGmail(env, userId);
    } catch {
      // Déjà journalisé et enregistré par syncGmail (état « error »).
    }
  }
}
