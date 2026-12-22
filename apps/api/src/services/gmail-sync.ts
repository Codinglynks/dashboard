import type { MailListResponse, MailSummary } from '@panel/shared';
import type { Bindings } from '../env';
import { getSyncState, setSyncState } from '../db/sync';
import { withGoogle } from '../integrations/google/api';
import {
  getInboxUnreadTotal,
  getMetadata,
  getProfile,
  HistoryExpiredError,
  listHistory,
  listInbox,
  type MailMeta,
} from '../integrations/google/gmail';
import { GoogleAccessError } from '../integrations/google/tokens';
import { writeLog } from '../lib/logger';

/** Plafond de messages dont on charge les métadonnées par synchro (sous-requêtes du plan gratuit). */
export const MAX_METADATA_FETCH = 12;
const MAX_CACHED = 100;

function upsertStatement(db: D1Database, userId: string, m: MailMeta): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO gmail_messages (user_id, id, thread_id, from_name, from_addr, subject, date_ts, unread)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM identities WHERE user_id = ? AND provider = 'google')
       ON CONFLICT (user_id, id) DO UPDATE SET thread_id = excluded.thread_id, from_name = excluded.from_name,
         from_addr = excluded.from_addr, subject = excluded.subject, date_ts = excluded.date_ts,
         unread = excluded.unread`,
    )
    .bind(
      userId,
      m.id,
      m.threadId,
      m.fromName,
      m.fromAddr,
      (m.subject ?? '').slice(0, 300),
      m.dateTs,
      m.unread ? 1 : 0,
      // Compte Google détaché pendant la synchronisation : rien n'est enregistré.
      userId,
    );
}

async function fetchMetadata(token: string, ids: string[]): Promise<MailMeta[]> {
  const out: MailMeta[] = [];
  for (const id of ids.slice(0, MAX_METADATA_FETCH)) {
    const m = await getMetadata(token, id);
    if (m) out.push(m);
  }
  return out;
}

export interface GmailSyncResult {
  mode: 'full' | 'incremental';
  fetched: number;
}

/**
 * Synchronise le cache de métadonnées Gmail d'un utilisateur.
 *  - 1re synchro (ou historique expiré) : messages.list puis messages.get(format=metadata).
 *  - ensuite : history.list depuis le dernier `historyId` stocké.
 * Le contenu des mails n'est jamais lu ni stocké ici.
 */
export async function syncGmail(env: Bindings, userId: string): Promise<GmailSyncResult> {
  const state = await getSyncState(env.DB, userId, 'gmail');
  try {
    const result = await withGoogle(env, userId, 'gmail', async (token) => {
      if (state?.cursor) {
        try {
          const changes = await listHistory(token, state.cursor);
          const metas = await fetchMetadata(token, changes.added);
          const statements: D1PreparedStatement[] = metas.map((m) =>
            upsertStatement(env.DB, userId, m),
          );
          for (const [id, unread] of changes.unreadChanged) {
            statements.push(
              env.DB.prepare(
                'UPDATE gmail_messages SET unread = ? WHERE user_id = ? AND id = ?',
              ).bind(unread ? 1 : 0, userId, id),
            );
          }
          for (const id of changes.deleted) {
            statements.push(
              env.DB.prepare('DELETE FROM gmail_messages WHERE user_id = ? AND id = ?').bind(
                userId,
                id,
              ),
            );
          }
          if (statements.length) await env.DB.batch(statements);
          const total = await getInboxUnreadTotal(token);
          return {
            mode: 'incremental' as const,
            fetched: metas.length,
            cursor: changes.historyId,
            total,
          };
        } catch (err) {
          if (!(err instanceof HistoryExpiredError)) throw err;
          // historique expiré : repli sur une synchro complète ci-dessous
        }
      }
      // Le curseur est lu AVANT la liste, pour ne manquer aucun message arrivé entre-temps.
      const profile = await getProfile(token);
      const ids = await listInbox(token, MAX_METADATA_FETCH);
      const metas = await fetchMetadata(token, ids);
      const statements: D1PreparedStatement[] = [
        env.DB.prepare('DELETE FROM gmail_messages WHERE user_id = ?').bind(userId),
        ...metas.map((m) => upsertStatement(env.DB, userId, m)),
      ];
      await env.DB.batch(statements);
      const total = await getInboxUnreadTotal(token);
      return { mode: 'full' as const, fetched: metas.length, cursor: profile.historyId, total };
    });

    await env.DB.prepare(
      `DELETE FROM gmail_messages WHERE user_id = ? AND id NOT IN
         (SELECT id FROM gmail_messages WHERE user_id = ? ORDER BY date_ts DESC LIMIT ${MAX_CACHED})`,
    )
      .bind(userId, userId)
      .run();
    await setSyncState(env.DB, userId, 'gmail', {
      status: 'ok',
      cursor: result.cursor,
      meta: { unreadTotal: result.total },
    });
    await writeLog(env.DB, {
      level: 'info',
      category: 'sync',
      event: 'gmail_sync_ok',
      userId,
      method: 'google',
      detail: { mode: result.mode, fetched: result.fetched },
    });
    return { mode: result.mode, fetched: result.fetched };
  } catch (err) {
    const reason =
      err instanceof GoogleAccessError ? err.code : err instanceof Error ? err.name : 'unknown';
    await setSyncState(env.DB, userId, 'gmail', { status: 'error', error: reason });
    await writeLog(env.DB, {
      level: err instanceof GoogleAccessError ? 'warn' : 'error',
      category: 'sync',
      event: 'gmail_sync_error',
      userId,
      method: 'google',
      detail: { reason },
    });
    throw err;
  }
}

interface CachedRow {
  id: string;
  thread_id: string | null;
  from_name: string | null;
  from_addr: string | null;
  subject: string | null;
  date_ts: number | null;
  unread: number;
}

export function rowToSummary(r: CachedRow): MailSummary {
  return {
    id: r.id,
    threadId: r.thread_id,
    fromName: r.from_name,
    fromAddr: r.from_addr,
    subject: r.subject,
    date: r.date_ts ? new Date(r.date_ts * 1000).toISOString() : null,
    unread: r.unread === 1,
  };
}

export async function readCachedMail(
  db: D1Database,
  userId: string,
  opts: { unreadOnly: boolean; limit: number },
): Promise<MailListResponse> {
  const rows = await db
    .prepare(
      `SELECT * FROM gmail_messages WHERE user_id = ? ${opts.unreadOnly ? 'AND unread = 1' : ''}
       ORDER BY date_ts DESC LIMIT ?`,
    )
    .bind(userId, Math.min(opts.limit, 50))
    .all<CachedRow>();
  const state = await getSyncState(db, userId, 'gmail');
  let unreadTotal: number | null = null;
  if (state?.meta) {
    try {
      unreadTotal = (JSON.parse(state.meta) as { unreadTotal?: number | null }).unreadTotal ?? null;
    } catch {
      /* méta illisible */
    }
  }
  return {
    messages: rows.results.map(rowToSummary),
    unreadTotal,
    lastSyncAt: state?.last_sync_at ?? null,
    lastStatus: state?.last_status ?? null,
    lastError: state?.last_error ?? null,
  };
}
