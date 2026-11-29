import type { Priority, Task, TaskInput, TaskPatch, TaskSource, TaskStatus } from '@panel/shared';
import { nowIso, randomId } from './util';

export interface TaskRow {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  estimated_minutes: number | null;
  priority: Priority;
  due_at: string | null;
  status: TaskStatus;
  source: TaskSource;
  source_ref: string | null;
  source_url: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  calendar_event_id: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export function toTask(r: TaskRow): Task {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    estimatedMinutes: r.estimated_minutes,
    priority: r.priority,
    dueAt: r.due_at,
    status: r.status,
    source: r.source,
    sourceRef: r.source_ref,
    sourceUrl: r.source_url,
    scheduledStart: r.scheduled_start,
    scheduledEnd: r.scheduled_end,
    calendarEventId: r.calendar_event_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const PRIORITY_ORDER = `CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END`;

/** Toutes les requêtes filtrent sur user_id : l'isolation entre utilisateurs en dépend. */
export async function listTasks(
  db: D1Database,
  userId: string,
  opts: { status?: TaskStatus | 'open'; limit?: number } = {},
): Promise<TaskRow[]> {
  let where = 'user_id = ?';
  if (opts.status === 'open') where += " AND status != 'done'";
  else if (opts.status) where += ' AND status = ?';
  const stmt = db.prepare(
    `SELECT * FROM tasks WHERE ${where}
     ORDER BY CASE WHEN status = 'done' THEN 1 ELSE 0 END, ${PRIORITY_ORDER}, due_at IS NULL, due_at, created_at DESC
     LIMIT ${Math.min(opts.limit ?? 200, 500)}`,
  );
  const bound =
    opts.status && opts.status !== 'open' ? stmt.bind(userId, opts.status) : stmt.bind(userId);
  return (await bound.all<TaskRow>()).results;
}

export function getTask(db: D1Database, userId: string, id: string): Promise<TaskRow | null> {
  return db
    .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first<TaskRow>();
}

export async function createTask(
  db: D1Database,
  userId: string,
  input: TaskInput,
  extra: { source?: TaskSource; sourceRef?: string | null; sourceUrl?: string | null } = {},
): Promise<TaskRow> {
  const id = randomId();
  const now = nowIso();
  await db
    .prepare(
      `INSERT INTO tasks (id, user_id, title, description, estimated_minutes, priority, due_at, status,
                          source, source_ref, source_url, created_at, updated_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      userId,
      input.title,
      input.description ?? null,
      input.estimatedMinutes ?? null,
      input.priority,
      input.dueAt ?? null,
      input.status,
      extra.source ?? 'manual',
      extra.sourceRef ?? null,
      extra.sourceUrl ?? null,
      now,
      now,
      input.status === 'done' ? now : null,
    )
    .run();
  return (await getTask(db, userId, id))!;
}

export async function updateTask(
  db: D1Database,
  userId: string,
  id: string,
  patch: TaskPatch,
): Promise<TaskRow | null> {
  const current = await getTask(db, userId, id);
  if (!current) return null;
  const now = nowIso();
  const status = patch.status ?? current.status;
  const completedAt =
    status === 'done' ? (current.status === 'done' ? current.completed_at : now) : null;
  await db
    .prepare(
      `UPDATE tasks SET title = ?, description = ?, estimated_minutes = ?, priority = ?, due_at = ?,
              status = ?, completed_at = ?, updated_at = ?
        WHERE id = ? AND user_id = ?`,
    )
    .bind(
      patch.title ?? current.title,
      patch.description === undefined ? current.description : patch.description,
      patch.estimatedMinutes === undefined ? current.estimated_minutes : patch.estimatedMinutes,
      patch.priority ?? current.priority,
      patch.dueAt === undefined ? current.due_at : patch.dueAt,
      status,
      completedAt,
      now,
      id,
      userId,
    )
    .run();
  return getTask(db, userId, id);
}

export async function deleteTask(db: D1Database, userId: string, id: string): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function setTaskSchedule(
  db: D1Database,
  userId: string,
  id: string,
  s: { start: string | null; end: string | null; eventId: string | null },
): Promise<void> {
  await db
    .prepare(
      `UPDATE tasks SET scheduled_start = ?, scheduled_end = ?, calendar_event_id = ?, updated_at = ?
        WHERE id = ? AND user_id = ?`,
    )
    .bind(s.start, s.end, s.eventId, nowIso(), id, userId)
    .run();
}

export interface ImportedTask {
  sourceRef: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  sourceUrl?: string | null;
  priority: Priority;
  done: boolean;
}

/**
 * Import dédoublonné (clé unique user_id + source + source_ref). À la mise à jour, le titre,
 * la description et l'échéance suivent la source ; priorité et durée choisies par
 * l'utilisateur sont conservées. Une tâche terminée n'est jamais rouverte.
 */
export function upsertImportedTaskStatement(
  db: D1Database,
  userId: string,
  source: Exclude<TaskSource, 'manual'>,
  t: ImportedTask,
): D1PreparedStatement {
  const now = nowIso();
  return db
    .prepare(
      `INSERT INTO tasks (id, user_id, title, description, priority, due_at, status, source, source_ref,
                          source_url, created_at, updated_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, source, source_ref) WHERE source_ref IS NOT NULL DO UPDATE SET
         title = excluded.title,
         description = excluded.description,
         due_at = excluded.due_at,
         status = CASE WHEN excluded.status = 'done' THEN 'done' ELSE tasks.status END,
         completed_at = CASE WHEN excluded.status = 'done' AND tasks.status != 'done'
                             THEN excluded.completed_at ELSE tasks.completed_at END,
         updated_at = excluded.updated_at`,
    )
    .bind(
      randomId(),
      userId,
      t.title,
      t.description,
      t.priority,
      t.dueAt,
      t.done ? 'done' : 'todo',
      source,
      t.sourceRef,
      t.sourceUrl ?? null,
      now,
      now,
      t.done ? now : null,
    );
}
