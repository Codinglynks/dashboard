import { revisionTitle, type RevisionPlan } from '@panel/shared';
import { localDateStr, zonedToUtcMs } from '../lib/time';
import type { TaskRow } from './tasks';
import { nowIso, randomId } from './util';

export interface PlanRow {
  id: string;
  user_id: string;
  homework_ref: string;
  subject: string;
  exam_date: string;
  dismissed_change: string | null;
  calendar_checked_at: number;
  created_at: string;
  updated_at: string;
}

export interface Exam {
  homeworkRef: string;
  subject: string;
  examDate: string;
}

export interface SessionTime {
  /** ms epoch UTC */
  start: number;
  end: number;
}

export function toPlan(r: PlanRow): RevisionPlan {
  return {
    id: r.id,
    homeworkRef: r.homework_ref,
    subject: r.subject,
    examDate: r.exam_date,
  };
}

/** Toutes les requêtes filtrent sur user_id : l'isolation entre utilisateurs en dépend. */
export async function listPlans(db: D1Database, userId: string): Promise<PlanRow[]> {
  const res = await db
    .prepare('SELECT * FROM revision_plans WHERE user_id = ? ORDER BY exam_date, created_at')
    .bind(userId)
    .all<PlanRow>();
  return res.results;
}

export function getPlan(db: D1Database, userId: string, id: string): Promise<PlanRow | null> {
  return db
    .prepare('SELECT * FROM revision_plans WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first<PlanRow>();
}

export function getPlanFor(
  db: D1Database,
  userId: string,
  homeworkRef: string,
): Promise<PlanRow | null> {
  return db
    .prepare('SELECT * FROM revision_plans WHERE user_id = ? AND homework_ref = ?')
    .bind(userId, homeworkRef)
    .first<PlanRow>();
}

export async function listSessions(
  db: D1Database,
  userId: string,
  planId: string,
): Promise<TaskRow[]> {
  const res = await db
    .prepare('SELECT * FROM tasks WHERE user_id = ? AND plan_id = ? ORDER BY scheduled_start')
    .bind(userId, planId)
    .all<TaskRow>();
  return res.results;
}

/** Séances à faire de tous les plans qui touchent [from, to], sauf celles du plan `exceptPlanId`. */
export async function listSessionsBetween(
  db: D1Database,
  userId: string,
  from: number,
  to: number,
  exceptPlanId: string | null = null,
): Promise<TaskRow[]> {
  const res = await db
    .prepare(
      `SELECT * FROM tasks
        WHERE user_id = ? AND plan_id IS NOT NULL AND plan_id IS NOT ? AND status <> 'done'
          AND scheduled_start < ? AND scheduled_end > ?`,
    )
    .bind(userId, exceptPlanId, new Date(to).toISOString(), new Date(from).toISOString())
    .all<TaskRow>();
  return res.results;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** Échéance d'une séance : la fin de sa journée. */
const dueAt = (s: SessionTime, tz: string) =>
  iso(zonedToUtcMs(localDateStr(s.start, tz), '23:59', tz));

function insertSession(
  db: D1Database,
  userId: string,
  planId: string,
  exam: Exam,
  s: SessionTime,
  tz: string,
): D1PreparedStatement {
  const now = nowIso();
  return db
    .prepare(
      `INSERT INTO tasks (id, user_id, title, estimated_minutes, priority, due_at, status, source,
                          scheduled_start, scheduled_end, created_at, updated_at,
                          linked_ref, linked_date, linked_subject, plan_id)
       VALUES (?, ?, ?, ?, 'normal', ?, 'todo', 'manual', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      randomId(),
      userId,
      revisionTitle(exam.subject),
      Math.round((s.end - s.start) / 60_000),
      dueAt(s, tz),
      iso(s.start),
      iso(s.end),
      now,
      now,
      exam.homeworkRef,
      exam.examDate,
      exam.subject,
      planId,
    );
}

/** Nouvelle heure d'une séance : son échéance suit. */
export function moveSessionStatement(
  db: D1Database,
  userId: string,
  id: string,
  s: SessionTime,
  tz: string,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE tasks SET scheduled_start = ?, scheduled_end = ?, estimated_minutes = ?, due_at = ?, updated_at = ?
        WHERE id = ? AND user_id = ? AND plan_id IS NOT NULL`,
    )
    .bind(
      iso(s.start),
      iso(s.end),
      Math.round((s.end - s.start) / 60_000),
      dueAt(s, tz),
      nowIso(),
      id,
      userId,
    );
}

/** Crée le plan et ses séances d'un bloc. `false` : un plan existe déjà pour ce contrôle. */
export async function createPlan(
  db: D1Database,
  userId: string,
  exam: Exam,
  sessions: SessionTime[],
  tz: string,
): Promise<boolean> {
  const id = randomId();
  const now = nowIso();
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO revision_plans (id, user_id, homework_ref, subject, exam_date, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, userId, exam.homeworkRef, exam.subject, exam.examDate, now, now),
      ...sessions.map((s) => insertSession(db, userId, id, exam, s, tz)),
    ]);
    return true;
  } catch (err) {
    if (String(err).includes('UNIQUE')) return false;
    throw err;
  }
}

/** Remplace le contrôle et les séances à faire du plan, d'un bloc ; les séances faites restent. */
export async function updatePlan(
  db: D1Database,
  userId: string,
  plan: PlanRow,
  exam: Exam,
  changes: { add: SessionTime[]; move: (SessionTime & { id: string })[]; remove: string[] },
  tz: string,
): Promise<void> {
  const now = nowIso();
  await db.batch([
    db
      .prepare(
        `UPDATE revision_plans SET homework_ref = ?, subject = ?, exam_date = ?, dismissed_change = NULL, updated_at = ?
          WHERE id = ? AND user_id = ?`,
      )
      .bind(exam.homeworkRef, exam.subject, exam.examDate, now, plan.id, userId),
    db
      .prepare(
        'UPDATE tasks SET linked_ref = ?, linked_date = ?, linked_subject = ? WHERE plan_id = ? AND user_id = ?',
      )
      .bind(exam.homeworkRef, exam.examDate, exam.subject, plan.id, userId),
    ...changes.remove.map((id) =>
      db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').bind(id, userId),
    ),
    ...changes.move.map((s) => moveSessionStatement(db, userId, s.id, s, tz)),
    ...changes.add.map((s) => insertSession(db, userId, plan.id, exam, s, tz)),
    deleteEmptyPlans(db, userId),
  ]);
}

/** Un plan sans séance n'existe plus : « Réviser » en propose un nouveau. */
export function deleteEmptyPlans(db: D1Database, userId: string): D1PreparedStatement {
  return db
    .prepare(
      `DELETE FROM revision_plans WHERE user_id = ?
          AND NOT EXISTS (SELECT 1 FROM tasks WHERE tasks.plan_id = revision_plans.id)`,
    )
    .bind(userId);
}

/** Supprime le plan et toutes ses séances (cascade). */
export async function deletePlan(db: D1Database, userId: string, id: string): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM revision_plans WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}
