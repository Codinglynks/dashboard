import type { Bindings } from '../env';
import { setSyncState } from '../db/sync';
import { getIdentity } from '../db/users';
import { gmailEnabled } from '../lib/google-config';
import { featuresOf, readGoogleData } from '../integrations/google/tokens';
import { asEdCaller } from '../lib/ed-limits';
import { HttpError } from '../lib/http';
import { writeLog } from '../lib/logger';
import { EdSyncError, syncEcoleDirecte } from './ed';
import { analyzeMails } from './mail-analysis';
import { nextToAnalyze } from '../db/ai';
import { syncGmail } from './gmail-sync';
import { notifyNewGrades, notifyNewHomework, notifyNewMails, runReminders } from './push';

/** Les crons déclarés dans wrangler.toml (UTC). */
export const CRON_GMAIL = '*/15 * * * *';
export const CRON_AI = '5,20,35,50 * * * *';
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
      WHERE i.provider = ?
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
      const { newGrades, newHomework } = await asEdCaller({ db: env.DB, userId }, () =>
        syncEcoleDirecte(env, userId),
      );
      if (newGrades.length > 0) await notifyNewGrades(env, userId, newGrades);
      if (newHomework.length > 0) await notifyNewHomework(env, userId, newHomework);
    } catch (err) {
      if (err instanceof EdSyncError) {
        // Fait tourner la file (last_sync_at mis à jour) sans retenter en boucle.
        if (err.code === 'reauth_required' || err.code === 'student_required') {
          await setSyncState(env.DB, userId, 'ecoledirecte', { status: 'error', error: err.code });
        }
      } else if (!(err instanceof HttpError)) {
        // HttpError : limite d'appels atteinte, le compte passera en premier la prochaine fois.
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
  if (!gmailEnabled(env)) return; // Google omis ou DISABLE_GMAIL : ignoré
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
      await notifyNewMails(env, userId);
    } catch {
      // Déjà journalisé et enregistré par syncGmail (état « error »).
    }
  }
}

/**
 * Rappels du soir, puis analyse des mails. Les deux partagent un cron (cinq au plus par compte Cloudflare gratuit) :
 * l'analyse attend le passage suivant si des rappels sont partis, pour ne pas dépasser la limite de sous-requêtes.
 */
export async function runRemindersAndAnalysis(env: Bindings): Promise<void> {
  if ((await runReminders(env, batchSize(env))) === 0) await runMailAnalysis(env);
}

/** Analyse des mails à répondre : un utilisateur par passage, à part de la synchro (limite de sous-requêtes). */
export async function runMailAnalysis(env: Bindings): Promise<void> {
  if (!gmailEnabled(env)) return;
  const userId = await nextToAnalyze(env.DB);
  if (userId) await analyzeMails(env, userId);
}
