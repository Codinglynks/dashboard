import type { Bindings } from './env';
import { nowSec } from './lib/http';
import { configureEd } from './integrations/ecoledirecte';
import { writeLog } from './lib/logger';
import { ANNOUNCEMENT_RETENTION_DAYS } from './services/announcements';
import { ED_CACHE_MAX_AGE_MS } from './services/ed-cache';
import { reencrypt } from './services/reencrypt';
import {
  CRON_AI,
  CRON_CLEANUP,
  CRON_ED,
  CRON_GMAIL,
  runEdSync,
  runGmailSync,
  runRemindersAndAnalysis,
} from './services/cron-sync';

export async function cleanup(env: Bindings): Promise<void> {
  const now = nowSec();
  const retentionDays = Number(env.LOG_RETENTION_DAYS ?? '90') || 90;
  const cutoffIso = new Date(Date.now() - retentionDays * 86400_000).toISOString();
  const statements = [
    env.DB.prepare('DELETE FROM logs WHERE created_at < ?').bind(cutoffIso),
    env.DB.prepare('DELETE FROM audit_log WHERE created_at < ?').bind(cutoffIso),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at_ts < ?').bind(now),
    env.DB.prepare('DELETE FROM rate_limits WHERE window_start_ts < ?').bind(now - 86400),
    env.DB.prepare('DELETE FROM login_challenges WHERE expires_at_ts < ?').bind(now),
    env.DB.prepare('DELETE FROM oauth_states WHERE expires_at_ts < ?').bind(now),
    env.DB.prepare('DELETE FROM web_handoffs WHERE expires_at_ts < ?').bind(now),
    env.DB.prepare('DELETE FROM trusted_device_challenges WHERE expires_at_ts < ?').bind(now),
    env.DB.prepare('DELETE FROM app_challenges WHERE expires_at_ts < ?').bind(now),
    env.DB.prepare('DELETE FROM bootstrap_codes WHERE expires_at_ts < ?').bind(now - 86400),
    env.DB.prepare('DELETE FROM invitations WHERE expires_at_ts < ? ').bind(now - 30 * 86400),
    env.DB.prepare('DELETE FROM ed_cache WHERE fetched_at < ?').bind(
      Date.now() - ED_CACHE_MAX_AGE_MS,
    ),
    // Un mail n'est plus rappelé après 30 jours (REPLY_MAX_AGE_SEC).
    env.DB.prepare('DELETE FROM gmail_replies WHERE created_at < ?').bind(
      new Date(Date.now() - 60 * 86400_000).toISOString(),
    ),
    // Les lectures partent avec l'annonce (ON DELETE CASCADE).
    env.DB.prepare(
      'DELETE FROM announcements WHERE expires_at IS NOT NULL AND expires_at < ?',
    ).bind(new Date(Date.now() - ANNOUNCEMENT_RETENTION_DAYS * 86400_000).toISOString()),
  ];
  await env.DB.batch(statements);
}

export async function runScheduled(controller: ScheduledController, env: Bindings): Promise<void> {
  configureEd({
    apiBase: env.ED_API_BASE,
    relayKey: env.ED_RELAY_KEY,
    wireguardConf: env.ED_WIREGUARD_CONF,
    relayQueue: env.RELAY_QUEUE,
    protocol: env.ED_PROTOCOL,
  });
  try {
    switch (controller.cron) {
      case CRON_CLEANUP:
        await cleanup(env);
        await writeLog(env.DB, {
          level: 'info',
          category: 'sync',
          event: 'cleanup_done',
          detail: { reencrypted: await reencrypt(env) },
        });
        break;
      case CRON_GMAIL:
        await runGmailSync(env);
        break;
      case CRON_AI:
        await runRemindersAndAnalysis(env);
        break;
      case CRON_ED:
        await runEdSync(env);
        break;
    }
  } catch (err) {
    await writeLog(env.DB, {
      level: 'error',
      category: 'sync',
      event: 'cron_failed',
      detail: { cron: controller.cron, error: err instanceof Error ? err.name : 'unknown' },
    });
  }
}
