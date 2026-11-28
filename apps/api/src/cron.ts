import type { Bindings } from './env';
import { nowSec } from './lib/http';
import { configureEd } from './integrations/ecoledirecte';
import { writeLog } from './lib/logger';
import { CRON_CLEANUP, CRON_ED, CRON_GMAIL, runEdSync, runGmailSync } from './services/cron-sync';

function originOf(url: string | undefined): string | undefined {
  try {
    return url ? new URL(url).origin : undefined;
  } catch {
    return undefined;
  }
}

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
    env.DB.prepare('DELETE FROM bootstrap_codes WHERE expires_at_ts < ?').bind(now - 86400),
    env.DB.prepare('DELETE FROM invitations WHERE expires_at_ts < ? ').bind(now - 30 * 86400),
  ];
  await env.DB.batch(statements);
}

export async function runScheduled(controller: ScheduledController, env: Bindings): Promise<void> {
  // Sans requête entrante, l'origine vient d'APP_URL (à définir avec Corsfix).
  configureEd({
    apiBase: env.ED_API_BASE,
    proxy: env.ED_PROXY,
    corsfixKey: env.CORSFIX_API_KEY,
    origin: originOf(env.APP_URL),
  });
  try {
    switch (controller.cron) {
      case CRON_CLEANUP:
        await cleanup(env);
        await writeLog(env.DB, { level: 'info', category: 'sync', event: 'cleanup_done' });
        break;
      case CRON_GMAIL:
        await runGmailSync(env);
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
