import type { Priority, Task, TaskInput, TaskPatch, TaskSource, TaskStatus } from '@panel/shared';
import { deleteEmptyPlans, removeSessionStatement, TO_SEND } from './revision';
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
  linked_ref: string | null;
  linked_date: string | null;
  linked_subject: string | null;
  plan_id: string | null;
  calendar_state: CalendarState | null;
}

/**
 * Séance de révision dans Google Agenda (`null` : gardée dans Panel seulement). `removing` : supprimée dans Panel et
 * détachée de son plan, la ligne ne sert plus qu'à retirer son événement.
 */
export type CalendarState = 'pending' | 'synced' | 'removing';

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
    completedAt: r.completed_at,
    linkedRef: r.linked_ref,
    linkedDate: r.linked_date,
    linkedSubject: r.linked_subject,
    planId: r.plan_id,
    calendarState: r.calendar_state === 'removing' ? null : r.calendar_state,
  };
}

const PRIORITY_ORDER = `CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END`;

/** Toutes les requêtes filtrent sur user_id : l'isolation entre utilisateurs en dépend. */
export async function listTasks(
  db: D1Database,
  userId: string,
  opts: { status?: TaskStatus | 'open'; limit?: number } = {},
): Promise<TaskRow[]> {
  let where = "user_id = ? AND calendar_state IS NOT 'removing'";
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
    .prepare(
      "SELECT * FROM tasks WHERE id = ? AND user_id = ? AND calendar_state IS NOT 'removing'",
    )
    .bind(id, userId)
    .first<TaskRow>();
}

export function getTaskByEvent(
  db: D1Database,
  userId: string,
  eventId: string,
): Promise<TaskRow | null> {
  return db
    .prepare('SELECT * FROM tasks WHERE user_id = ? AND calendar_event_id = ?')
    .bind(userId, eventId)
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
                          source, source_ref, source_url, created_at, updated_at, completed_at,
                          linked_ref, linked_date, linked_subject)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      input.linkedRef ?? null,
      input.linkedRef ? (input.linkedDate ?? null) : null,
      input.linkedRef ? (input.linkedSubject ?? null) : null,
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
  // Le contrôle et le jour d'une séance de révision ne changent qu'avec son plan (services/revision.ts).
  if (current.plan_id) {
    const { status, title, description, priority } = patch;
    patch = { status, title, description, priority };
  }
  const linkedRef = patch.linkedRef === undefined ? current.linked_ref : patch.linkedRef;
  await db
    .prepare(
      `UPDATE tasks SET title = ?, description = ?, estimated_minutes = ?, priority = ?, due_at = ?,
              status = ?, completed_at = ?, linked_ref = ?, linked_date = ?, linked_subject = ?,
              calendar_state = ${TO_SEND}, updated_at = ?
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
      linkedRef,
      linkedRef ? (patch.linkedDate === undefined ? current.linked_date : patch.linkedDate) : null,
      linkedRef
        ? patch.linkedSubject === undefined
          ? current.linked_subject
          : patch.linkedSubject
        : null,
      now,
      id,
      userId,
    )
    .run();
  return getTask(db, userId, id);
}

/**
 * Supprime une tâche ; la dernière séance d'un plan de révision emporte le plan. Une séance envoyée à Google Agenda
 * y reste à retirer (services/revision-calendar.ts).
 */
export async function deleteTask(db: D1Database, userId: string, id: string): Promise<boolean> {
  const [kept, deleted] = await db.batch([
    removeSessionStatement(db, userId, id),
    db
      .prepare(
        "DELETE FROM tasks WHERE id = ? AND user_id = ? AND calendar_state IS NOT 'removing'",
      )
      .bind(id, userId),
    deleteEmptyPlans(db, userId),
  ]);
  return (kept?.meta.changes ?? 0) + (deleted?.meta.changes ?? 0) > 0;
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

/** Aligne le créneau des tâches liées à un événement Google déplacé. */
export async function moveTaskSchedule(
  db: D1Database,
  userId: string,
  eventId: string,
  s: { start: string; end: string },
): Promise<void> {
  await db
    .prepare(
      `UPDATE tasks SET scheduled_start = ?, scheduled_end = ?, updated_at = ?
        WHERE user_id = ? AND calendar_event_id = ?`,
    )
    .bind(s.start, s.end, nowIso(), userId, eventId)
    .run();
}

/**
 * Tâche dérivée d'un devoir École Directe (créée à la demande, pour le planifier) : dédoublonnée par
 * la clé unique user_id + source + source_ref. Un appel répété renvoie la même tâche ; le titre et
 * l'échéance suivent le devoir, le reste (priorité, durée, créneau, statut) est conservé.
 */
export async function upsertDerivedTask(
  db: D1Database,
  userId: string,
  t: { sourceRef: string; title: string; dueAt: string; done: boolean },
): Promise<TaskRow> {
  const now = nowIso();
  await db
    .prepare(
      `INSERT INTO tasks (id, user_id, title, priority, due_at, status, source, source_ref,
                          created_at, updated_at, completed_at)
       VALUES (?, ?, ?, 'normal', ?, ?, 'ecoledirecte', ?, ?, ?, ?)
       ON CONFLICT (user_id, source, source_ref) WHERE source_ref IS NOT NULL DO UPDATE SET
         title = excluded.title,
         due_at = excluded.due_at,
         updated_at = excluded.updated_at`,
    )
    .bind(
      randomId(),
      userId,
      t.title,
      t.dueAt,
      t.done ? 'done' : 'todo',
      t.sourceRef,
      now,
      now,
      t.done ? now : null,
    )
    .run();
  return (await db
    .prepare("SELECT * FROM tasks WHERE user_id = ? AND source = 'ecoledirecte' AND source_ref = ?")
    .bind(userId, t.sourceRef)
    .first<TaskRow>())!;
}
