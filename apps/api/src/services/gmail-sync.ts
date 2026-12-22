import {
  GMAIL_ARCHIVE,
  GMAIL_TRASH,
  type MailLabel,
  type MailSummary,
  type MailThread,
  type MailThreadsResponse,
} from '@panel/shared';
import type { Bindings } from '../env';
import { getSyncState, setSyncState } from '../db/sync';
import { withGoogle } from '../integrations/google/api';
import {
  getInboxUnreadTotal,
  getProfile,
  getThreadMeta,
  HistoryExpiredError,
  listHistory,
  listThreads,
  listUserLabels,
  type LabelChange,
  type MailMeta,
} from '../integrations/google/gmail';
import { GoogleAccessError } from '../integrations/google/tokens';
import { writeLog } from '../lib/logger';

/** Conversations relues par synchro automatique (limite de sous-requêtes du plan gratuit). */
export const MAX_THREADS_AUTO = 12;
/** Conversations relues par une synchro demandée par l'utilisateur ou à l'ouverture d'un libellé. */
export const MAX_THREADS_DIRECT = 30;
const PARALLEL_FETCHES = 5;
const MAX_CACHED = 600;
const STALE_AFTER_MS = 5 * 60_000;

const SYSTEM_LABELS: MailLabel[] = [
  { id: 'INBOX', name: 'Boîte de réception', kind: 'inbox' },
  { id: 'SENT', name: 'Envoyés', kind: 'sent' },
  { id: GMAIL_ARCHIVE, name: 'Archivés', kind: 'archive' },
  { id: GMAIL_TRASH, name: 'Corbeille', kind: 'trash' },
];
/** Messages jamais affichés dans une conversation. */
const HIDDEN_LABELS = ['SPAM', 'DRAFT', 'CHAT'];

export const isStale = (at: string | null | undefined) =>
  !at || Date.now() - Date.parse(at) > STALE_AFTER_MS;

export const isVisible = (m: { labelIds: string[] }) =>
  !m.labelIds.some((l) => HIDDEN_LABELS.includes(l));

/** Messages d'un fil visibles dans `label` : ceux de la corbeille n'apparaissent que dans celle-ci. */
export const visibleIn = <T>(mails: T[], label: string, labelsOf: (m: T) => string[]): T[] =>
  mails.filter((m) => labelsOf(m).includes(GMAIL_TRASH) === (label === GMAIL_TRASH));

/** Compte Google détaché pendant la synchronisation : rien n'est enregistré. */
const GOOGLE_LINKED = `EXISTS (SELECT 1 FROM identities WHERE user_id = ? AND provider = 'google')`;

/** Remplace en une requête tous les messages en cache des fils donnés. */
function replaceThreads(
  db: D1Database,
  userId: string,
  threads: { id: string; messages: MailMeta[] }[],
): D1PreparedStatement[] {
  const rows = threads.flatMap((t) =>
    t.messages.filter(isVisible).map((m) => ({
      id: m.id,
      thread: t.id,
      name: m.fromName,
      addr: m.fromAddr,
      to: m.to?.slice(0, 200) ?? null,
      subject: (m.subject ?? '').slice(0, 300),
      date: m.dateTs,
      unread: m.labelIds.includes('UNREAD') ? 1 : 0,
      labels: JSON.stringify(m.labelIds),
      files: m.hasAttachments ? 1 : 0,
    })),
  );
  return [
    db
      .prepare(
        `DELETE FROM gmail_messages WHERE user_id = ?
           AND thread_id IN (SELECT value FROM json_each(?))`,
      )
      .bind(userId, JSON.stringify(threads.map((t) => t.id))),
    db
      .prepare(
        `INSERT OR REPLACE INTO gmail_messages (user_id, id, thread_id, from_name, from_addr, to_addr,
           subject, date_ts, unread, label_ids, has_attachments, cached_at)
         SELECT ?, value ->> 'id', value ->> 'thread', value ->> 'name', value ->> 'addr', value ->> 'to',
           value ->> 'subject', value ->> 'date', value ->> 'unread', value ->> 'labels', value ->> 'files', ?
         FROM json_each(?) WHERE ${GOOGLE_LINKED}`,
      )
      .bind(userId, Date.now(), JSON.stringify(rows), userId),
  ];
}

async function fetchThreads(
  token: string,
  ids: string[],
): Promise<{ id: string; messages: MailMeta[] }[]> {
  const out: { id: string; messages: MailMeta[] }[] = [];
  for (let i = 0; i < ids.length; i += PARALLEL_FETCHES) {
    out.push(
      ...(await Promise.all(
        ids.slice(i, i + PARALLEL_FETCHES).map(async (id) => ({
          id,
          // Fil supprimé entre-temps : aucune ligne, il disparaît du cache.
          messages: (await getThreadMeta(token, id)) ?? [],
        })),
      )),
    );
  }
  return out;
}

async function refreshLabels(db: D1Database, userId: string, token: string): Promise<void> {
  const labels = [
    ...SYSTEM_LABELS.map((l) => ({ id: l.id, name: l.name, type: 'system' })),
    ...(await listUserLabels(token)).map((l) => ({ ...l, type: 'user' })),
  ];
  const json = JSON.stringify(labels);
  await db.batch([
    db
      .prepare(
        `DELETE FROM gmail_labels WHERE user_id = ?
           AND id NOT IN (SELECT value ->> 'id' FROM json_each(?))`,
      )
      .bind(userId, json),
    db
      .prepare(
        `INSERT INTO gmail_labels (user_id, id, name, type)
         SELECT ?, value ->> 'id', value ->> 'name', value ->> 'type' FROM json_each(?)
         WHERE ${GOOGLE_LINKED}
         ON CONFLICT (user_id, id) DO UPDATE SET name = excluded.name, type = excluded.type`,
      )
      .bind(userId, json, userId),
  ]);
}

interface CachedRow {
  id: string;
  thread_id: string | null;
  from_name: string | null;
  from_addr: string | null;
  to_addr: string | null;
  subject: string | null;
  date_ts: number | null;
  unread: number;
  label_ids: string;
  has_attachments: number;
}

interface CachedMail {
  row: CachedRow;
  labels: string[];
}

async function readCache(db: D1Database, userId: string): Promise<Map<string, CachedMail[]>> {
  const rows = await db
    .prepare('SELECT * FROM gmail_messages WHERE user_id = ? ORDER BY date_ts, id')
    .bind(userId)
    .all<CachedRow>();
  const threads = new Map<string, CachedMail[]>();
  for (const row of rows.results) {
    const id = row.thread_id ?? row.id;
    const mail = { row, labels: JSON.parse(row.label_ids) as string[] };
    const list = threads.get(id);
    if (list) list.push(mail);
    else threads.set(id, [mail]);
  }
  return threads;
}

/** Messages d'un fil qui le font apparaître dans `label` (vide : le fil n'y est pas). */
function inLabel(all: CachedMail[], label: string): CachedMail[] {
  const mails = visibleIn(all, label, (m) => m.labels);
  if (label !== GMAIL_ARCHIVE) return mails.filter((m) => m.labels.includes(label));
  if (mails.some((m) => m.labels.includes('INBOX'))) return [];
  return mails.filter((m) => !m.labels.includes('SENT'));
}

/** Relit chez Google les dernières conversations d'un libellé, sans tenir compte du cache. */
async function pullLabel(
  db: D1Database,
  userId: string,
  token: string,
  label: string,
  limit: number,
): Promise<number> {
  const ids = await listThreads(token, label, limit);
  const threads = await fetchThreads(token, ids);
  // Fils en cache qui ne sont plus dans le libellé chez Google : tous si la liste est complète, sinon
  // seulement ceux de la période relue (les plus anciens n'ont pas été vérifiés).
  const fetched = new Set(ids);
  const newest = (dates: (number | null)[]) => Math.max(0, ...dates.map((d) => d ?? 0));
  const since =
    ids.length < limit
      ? 0
      : Math.min(
          ...threads
            .filter((t) => t.messages.length > 0)
            .map((t) => newest(t.messages.map((m) => m.dateTs))),
        );
  const gone = [...(await readCache(db, userId))]
    .filter(
      ([id, mails]) =>
        !fetched.has(id) &&
        inLabel(mails, label).length > 0 &&
        newest(mails.map((m) => m.row.date_ts)) >= since,
    )
    .map(([id]) => ({ id, messages: [] }));
  await db.batch([
    ...replaceThreads(db, userId, [...threads, ...gone]),
    db
      .prepare('UPDATE gmail_labels SET synced_at = ? WHERE user_id = ? AND id = ?')
      .bind(new Date().toISOString(), userId, label),
  ]);
  return ids.length;
}

/** Applique des changements de libellés aux messages en cache ; renvoie les fils à relire. */
async function applyLabelChanges(
  db: D1Database,
  userId: string,
  changes: LabelChange[],
): Promise<string[]> {
  if (changes.length === 0) return [];
  const cache = new Map(
    [...(await readCache(db, userId)).values()].flat().map((m) => [m.row.id, m]),
  );
  const missing = new Set<string>();
  const updated = new Map<string, string[]>();
  for (const c of changes) {
    const labels = updated.get(c.messageId) ?? cache.get(c.messageId)?.labels;
    if (!labels) {
      // Message absent du cache qui revient dans la boîte de réception : son fil est à relire.
      if (c.threadId && c.add.includes('INBOX')) missing.add(c.threadId);
      continue;
    }
    updated.set(c.messageId, [
      ...new Set([...labels.filter((l) => !c.remove.includes(l)), ...c.add]),
    ]);
  }
  if (updated.size > 0) {
    const json = JSON.stringify(
      [...updated].map(([id, labels]) => ({
        id,
        labels: JSON.stringify(labels),
        unread: labels.includes('UNREAD') ? 1 : 0,
      })),
    );
    await db.batch([
      db
        .prepare(
          `UPDATE gmail_messages SET label_ids = j.value ->> 'labels', unread = j.value ->> 'unread'
           FROM json_each(?) AS j
           WHERE gmail_messages.user_id = ? AND gmail_messages.id = j.value ->> 'id'`,
        )
        .bind(json, userId),
      // Signalés comme spam.
      db
        .prepare(
          `DELETE FROM gmail_messages WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))`,
        )
        .bind(
          userId,
          JSON.stringify(
            [...updated].filter(([, labelIds]) => !isVisible({ labelIds })).map(([id]) => id),
          ),
        ),
    ]);
  }
  return [...missing];
}

export interface GmailSyncResult {
  mode: 'full' | 'incremental' | 'label';
  fetched: number;
}

/** Exécute une synchro et en enregistre le résultat (état affiché à l'utilisateur, journal). */
async function recorded(
  env: Bindings,
  userId: string,
  sync: (token: string) => Promise<GmailSyncResult & { cursor?: string }>,
): Promise<GmailSyncResult> {
  try {
    const { result, unreadTotal } = await withGoogle(env, userId, 'gmail', async (token) => ({
      result: await sync(token),
      unreadTotal: await getInboxUnreadTotal(token),
    }));
    await env.DB.prepare(
      `DELETE FROM gmail_messages WHERE user_id = ? AND id NOT IN
         (SELECT id FROM gmail_messages WHERE user_id = ?
          ORDER BY label_ids LIKE '%"INBOX"%' DESC, cached_at DESC, date_ts DESC LIMIT ${MAX_CACHED})`,
    )
      .bind(userId, userId)
      .run();
    await setSyncState(env.DB, userId, 'gmail', {
      status: 'ok',
      cursor: result.cursor,
      meta: { unreadTotal },
    });
    const { mode, fetched } = result;
    await writeLog(env.DB, {
      level: 'info',
      category: 'sync',
      event: 'gmail_sync_ok',
      userId,
      method: 'google',
      detail: { mode, fetched },
    });
    return { mode, fetched };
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

/** Synchro complète : libellés et boîte de réception. */
async function fullSync(env: Bindings, userId: string, token: string, limit: number) {
  // Le curseur est lu AVANT la liste, pour ne manquer aucun message arrivé entre-temps.
  const { historyId } = await getProfile(token);
  await refreshLabels(env.DB, userId, token);
  // Sans historique, les autres libellés du cache ne sont plus fiables : relus à leur ouverture.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM gmail_messages WHERE user_id = ?').bind(userId),
    env.DB.prepare('UPDATE gmail_labels SET synced_at = NULL WHERE user_id = ?').bind(userId),
  ]);
  const fetched = await pullLabel(env.DB, userId, token, 'INBOX', limit);
  return { mode: 'full' as const, fetched, cursor: historyId };
}

/**
 * Synchro automatique du cache de métadonnées (cron, ouverture de la page).
 *  - 1re synchro (ou historique expiré) : libellés et dernières conversations de la boîte de réception.
 *  - ensuite : history.list depuis le dernier `historyId` stocké.
 * Le contenu des mails n'est jamais lu ni stocké ici.
 */
export async function syncGmail(env: Bindings, userId: string): Promise<GmailSyncResult> {
  const state = await getSyncState(env.DB, userId, 'gmail');
  return recorded(env, userId, async (token) => {
    if (state?.cursor) {
      try {
        const changes = await listHistory(token, state.cursor);
        const missing = await applyLabelChanges(env.DB, userId, changes.labels);
        const ids = [...new Set([...changes.threads, ...missing])];
        // Trop de conversations à relire : une synchro complète plutôt que d'en oublier.
        if (ids.length <= MAX_THREADS_AUTO) {
          const threads = await fetchThreads(token, ids);
          if (threads.length > 0) await env.DB.batch(replaceThreads(env.DB, userId, threads));
          return {
            mode: 'incremental' as const,
            fetched: threads.length,
            cursor: changes.historyId,
          };
        }
      } catch (err) {
        if (!(err instanceof HistoryExpiredError)) throw err;
        // historique expiré : repli sur une synchro complète ci-dessous
      }
    }
    return fullSync(env, userId, token, MAX_THREADS_AUTO);
  });
}

/** Synchro demandée par l'utilisateur : relit libellés et conversations chez Google, cache ignoré. */
export async function syncGmailDirect(
  env: Bindings,
  userId: string,
  label: string,
): Promise<GmailSyncResult> {
  const state = await getSyncState(env.DB, userId, 'gmail');
  return recorded(env, userId, async (token) => {
    if (!state?.cursor && label === 'INBOX')
      return fullSync(env, userId, token, MAX_THREADS_DIRECT);
    await refreshLabels(env.DB, userId, token);
    const known = (await readLabels(env.DB, userId)).some((l) => l.id === label);
    const fetched = known ? await pullLabel(env.DB, userId, token, label, MAX_THREADS_DIRECT) : 0;
    return { mode: 'label' as const, fetched };
  });
}

/** Rafraîchit ce qu'il faut pour afficher `label` si le cache est absent, ancien ou en erreur. */
export async function ensureFresh(env: Bindings, userId: string, label: string): Promise<void> {
  const state = await getSyncState(env.DB, userId, 'gmail');
  if (!state?.cursor || isStale(state.last_sync_at) || state.last_status === 'error') {
    await syncGmail(env, userId);
  }
  if (label === 'INBOX') return;
  const row = await env.DB.prepare(
    'SELECT synced_at FROM gmail_labels WHERE user_id = ? AND id = ?',
  )
    .bind(userId, label)
    .first<{ synced_at: string | null }>();
  if (row && isStale(row.synced_at)) {
    await recorded(env, userId, async (token) => ({
      mode: 'label',
      fetched: await pullLabel(env.DB, userId, token, label, MAX_THREADS_DIRECT),
    }));
  }
}

/** Dossiers affichés : boîte de réception, envoyés, archives, corbeille, puis les libellés de l'utilisateur. */
export async function readLabels(db: D1Database, userId: string): Promise<MailLabel[]> {
  const rows = await db
    .prepare("SELECT id, name FROM gmail_labels WHERE user_id = ? AND type = 'user'")
    .bind(userId)
    .all<{ id: string; name: string }>();
  return [
    ...SYSTEM_LABELS,
    ...rows.results
      .map((r) => ({ id: r.id, name: r.name, kind: 'user' as const }))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
  ];
}

const toIso = (ts: number | null) => (ts ? new Date(ts * 1000).toISOString() : null);

function toThread(id: string, all: CachedMail[], label: string): MailThread | null {
  const mails = visibleIn(all, label, (m) => m.labels);
  const shown = inLabel(mails, label);
  const last = shown.at(-1);
  if (!last) return null;
  const sent = label === 'SENT';
  const author = sent ? last : (shown.findLast((m) => !m.labels.includes('SENT')) ?? last);
  return {
    id,
    lastMessageId: last.row.id,
    author: sent ? author.row.to_addr : (author.row.from_name ?? author.row.from_addr),
    subject: mails[0]!.row.subject,
    date: toIso(last.row.date_ts),
    unread: mails.some((m) => m.row.unread === 1),
    messageCount: mails.length,
    hasAttachments: mails.some((m) => m.row.has_attachments === 1),
  };
}

export async function readThreads(
  db: D1Database,
  userId: string,
  label: string,
): Promise<MailThreadsResponse> {
  const threads = [...(await readCache(db, userId))]
    .map(([id, mails]) => toThread(id, mails, label))
    .filter((t): t is MailThread => t !== null)
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const state = await getSyncState(db, userId, 'gmail');
  return {
    label,
    threads,
    lastSyncAt: state?.last_sync_at ?? null,
    lastStatus: state?.last_status ?? null,
    lastError: state?.last_error ?? null,
  };
}

/** Répercute sur le cache une modification acceptée par Gmail. */
export async function applyThreadChange(
  db: D1Database,
  userId: string,
  target: { threadId: string; messageId?: string },
  change: { add: string[]; remove: string[] },
): Promise<void> {
  const mails = (await readCache(db, userId)).get(target.threadId) ?? [];
  await applyLabelChanges(
    db,
    userId,
    mails
      .filter((m) => !target.messageId || m.row.id === target.messageId)
      .map((m) => ({ messageId: m.row.id, threadId: target.threadId, ...change })),
  );
}

/** Mails non lus de la boîte de réception (tableau de bord). */
export async function readUnreadMail(
  db: D1Database,
  userId: string,
  limit: number,
): Promise<{ messages: MailSummary[]; unreadTotal: number | null }> {
  const rows = await db
    .prepare(
      `SELECT * FROM gmail_messages WHERE user_id = ? AND unread = 1 AND label_ids LIKE '%"INBOX"%'
         AND label_ids NOT LIKE '%"TRASH"%'
       ORDER BY date_ts DESC LIMIT ?`,
    )
    .bind(userId, limit)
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
    messages: rows.results.map((r) => ({
      id: r.id,
      threadId: r.thread_id,
      fromName: r.from_name,
      fromAddr: r.from_addr,
      subject: r.subject,
      date: toIso(r.date_ts),
      unread: true,
    })),
    unreadTotal,
  };
}

/** Met à jour le nombre de non lus du tableau de bord après une lecture. */
export async function refreshUnreadTotal(
  db: D1Database,
  userId: string,
  token: string,
): Promise<void> {
  await db
    .prepare("UPDATE sync_state SET meta = ? WHERE user_id = ? AND kind = 'gmail'")
    .bind(JSON.stringify({ unreadTotal: await getInboxUnreadTotal(token) }), userId)
    .run();
}
