export type SyncKind = 'ecoledirecte' | 'gmail';

export interface SyncStateRow {
  user_id: string;
  kind: SyncKind;
  last_sync_at: string | null;
  last_status: 'ok' | 'error' | null;
  last_error: string | null;
  cursor: string | null;
  meta: string | null;
}

export function getSyncState(
  db: D1Database,
  userId: string,
  kind: SyncKind,
): Promise<SyncStateRow | null> {
  return db
    .prepare('SELECT * FROM sync_state WHERE user_id = ? AND kind = ?')
    .bind(userId, kind)
    .first<SyncStateRow>();
}

/** Enregistre le résultat d'une synchro. `cursor` n'est modifié que s'il est fourni. */
export async function setSyncState(
  db: D1Database,
  userId: string,
  kind: SyncKind,
  s: {
    status: 'ok' | 'error';
    error?: string | null;
    cursor?: string | null;
    meta?: Record<string, unknown>;
  },
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO sync_state (user_id, kind, last_sync_at, last_status, last_error, cursor, meta)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, kind) DO UPDATE SET
         last_sync_at = excluded.last_sync_at,
         last_status = excluded.last_status,
         last_error = excluded.last_error,
         cursor = CASE WHEN ?8 THEN excluded.cursor ELSE sync_state.cursor END,
         meta = CASE WHEN ?9 THEN excluded.meta ELSE sync_state.meta END`,
    )
    .bind(
      userId,
      kind,
      now,
      s.status,
      s.error ?? null,
      s.cursor ?? null,
      s.meta ? JSON.stringify(s.meta) : null,
      s.cursor !== undefined ? 1 : 0,
      s.meta !== undefined ? 1 : 0,
    )
    .run();
}
