import { revisionTitle, type RevisionPlan, type RevisionRemoval } from '@panel/shared';
import { localDateStr, zonedToUtcMs } from '../lib/time';
import type { CalendarState, TaskRow } from './tasks';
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

/** Séance à ajouter, avec son objectif. */
export interface NewSession extends SessionTime {
  objective: string | null;
}

/** État d'une séance modifiée dans Panel : à renvoyer si elle est dans Google Agenda. */
export const TO_SEND = "CASE WHEN calendar_state IS NULL THEN NULL ELSE 'pending' END";

export function toPlan(r: PlanRow): RevisionPlan {
  return {
    id: r.id,
    homeworkRef: r.homework_ref,
    subject: r.subject,
    examDate: r.exam_date,
    dismissedChange: r.dismissed_change,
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
  s: NewSession,
  tz: string,
  state: CalendarState | null,
): D1PreparedStatement {
  const now = nowIso();
  return db
    .prepare(
      `INSERT INTO tasks (id, user_id, title, description, estimated_minutes, priority, due_at, status, source,
                          scheduled_start, scheduled_end, created_at, updated_at,
                          linked_ref, linked_date, linked_subject, plan_id, calendar_state)
       VALUES (?, ?, ?, ?, ?, 'normal', ?, 'todo', 'manual', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      randomId(),
      userId,
      revisionTitle(exam.subject),
      s.objective,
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
      state,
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
      `UPDATE tasks SET scheduled_start = ?, scheduled_end = ?, estimated_minutes = ?, due_at = ?, updated_at = ?,
              calendar_state = ${TO_SEND}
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

/**
 * Supprime une séance. Si Google Agenda a pu la recevoir, la ligne reste, détachée du plan, jusqu'à ce que son
 * événement soit retiré.
 */
export function removeSessionStatement(
  db: D1Database,
  userId: string,
  id: string,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE tasks SET plan_id = NULL, calendar_state = 'removing', updated_at = ?
        WHERE id = ? AND user_id = ? AND plan_id IS NOT NULL AND calendar_state IS NOT NULL`,
    )
    .bind(nowIso(), id, userId);
}

/** Crée le plan et ses séances d'un bloc. `false` : un plan existe déjà pour ce contrôle. */
export async function createPlan(
  db: D1Database,
  userId: string,
  exam: Exam,
  sessions: NewSession[],
  tz: string,
  state: CalendarState | null,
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
      ...sessions.map((s) => insertSession(db, userId, id, exam, s, tz, state)),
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
  changes: {
    add: NewSession[];
    move: (SessionTime & { id: string })[];
    /** Objectifs modifiés. */
    describe: { id: string; objective: string | null }[];
    remove: string[];
  },
  tz: string,
  state: CalendarState | null,
): Promise<void> {
  const now = nowIso();
  await db.batch([
    db
      .prepare(
        `UPDATE revision_plans SET homework_ref = ?1, subject = ?2, exam_date = ?3, updated_at = ?4,
                dismissed_change = CASE WHEN homework_ref = ?1 AND exam_date = ?3 THEN dismissed_change END
          WHERE id = ?5 AND user_id = ?6`,
      )
      .bind(exam.homeworkRef, exam.subject, exam.examDate, now, plan.id, userId),
    db
      .prepare(
        // L'événement Google cite la matière et le jour du contrôle.
        `UPDATE tasks SET linked_ref = ?1, linked_date = ?2, linked_subject = ?3, updated_at = ?6,
                calendar_state = CASE WHEN linked_date = ?2 AND linked_subject = ?3 THEN calendar_state ELSE ${TO_SEND} END
          WHERE plan_id = ?4 AND user_id = ?5`,
      )
      .bind(exam.homeworkRef, exam.examDate, exam.subject, plan.id, userId, now),
    ...changes.remove.flatMap((id) => [
      removeSessionStatement(db, userId, id),
      db
        .prepare('DELETE FROM tasks WHERE id = ? AND user_id = ? AND calendar_state IS NULL')
        .bind(id, userId),
    ]),
    ...changes.move.map((s) => moveSessionStatement(db, userId, s.id, s, tz)),
    ...changes.describe.map((s) =>
      db
        .prepare(
          `UPDATE tasks SET description = ?, updated_at = ?, calendar_state = ${TO_SEND}
            WHERE id = ? AND user_id = ? AND plan_id IS NOT NULL`,
        )
        .bind(s.objective, now, s.id, userId),
    ),
    ...changes.add.map((s) => insertSession(db, userId, plan.id, exam, s, tz, state)),
    deleteEmptyPlans(db, userId),
  ]);
}

/** Garde le plan tel quel malgré ce changement du contrôle. */
export async function dismissChange(
  db: D1Database,
  userId: string,
  id: string,
  change: string,
): Promise<PlanRow | null> {
  return db
    .prepare(
      'UPDATE revision_plans SET dismissed_change = ? WHERE id = ? AND user_id = ? RETURNING *',
    )
    .bind(change, id, userId)
    .first<PlanRow>();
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

/** Supprime le plan et ses séances (cascade), sauf celles à retirer de Google Agenda, détachées du plan. */
export async function deletePlan(db: D1Database, userId: string, id: string): Promise<boolean> {
  const [, res] = await db.batch([
    db
      .prepare(
        `UPDATE tasks SET plan_id = NULL, calendar_state = 'removing', updated_at = ?
          WHERE plan_id = ? AND user_id = ? AND calendar_state IS NOT NULL`,
      )
      .bind(nowIso(), id, userId),
    db.prepare('DELETE FROM revision_plans WHERE id = ? AND user_id = ?').bind(id, userId),
  ]);
  return (res?.meta.changes ?? 0) > 0;
}

// --- Google Agenda (services/revision-calendar.ts) ------------------------------------------------------------

/** Envoie aussi à Google Agenda les séances à faire d'un plan gardé jusque-là dans Panel. */
export async function addPlanToCalendar(
  db: D1Database,
  userId: string,
  planId: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE tasks SET calendar_state = 'pending'
        WHERE plan_id = ? AND user_id = ? AND calendar_state IS NULL AND status <> 'done'`,
    )
    .bind(planId, userId)
    .run();
}

/** Séances à envoyer ou à retirer de Google Agenda, les dernières modifiées d'abord. */
export async function listUnsent(
  db: D1Database,
  userId: string,
  limit: number,
): Promise<TaskRow[]> {
  const res = await db
    .prepare(
      `SELECT * FROM tasks WHERE user_id = ? AND calendar_state IN ('pending', 'removing')
        ORDER BY updated_at DESC, scheduled_start LIMIT ?`,
    )
    .bind(userId, limit)
    .all<TaskRow>();
  return res.results;
}

export async function listRemovals(db: D1Database, userId: string): Promise<RevisionRemoval[]> {
  const res = await db
    .prepare(
      `SELECT id, linked_ref AS homeworkRef, scheduled_start AS start FROM tasks
        WHERE user_id = ? AND calendar_state = 'removing' ORDER BY scheduled_start`,
    )
    .bind(userId)
    .all<RevisionRemoval>();
  return res.results;
}

/** Séance envoyée telle qu'elle a été lue : une modification faite entre-temps reste à envoyer. */
export function sentStatement(db: D1Database, row: TaskRow, eventId: string): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE tasks SET calendar_state = 'synced', calendar_event_id = ?
        WHERE id = ? AND user_id = ? AND calendar_state = 'pending' AND updated_at = ?`,
    )
    .bind(eventId, row.id, row.user_id, row.updated_at);
}

/** Événement retiré de Google Agenda : la séance supprimée n'a plus lieu d'être gardée. */
export function removedStatement(db: D1Database, row: TaskRow): D1PreparedStatement {
  return db
    .prepare("DELETE FROM tasks WHERE id = ? AND user_id = ? AND calendar_state = 'removing'")
    .bind(row.id, row.user_id);
}

/** Séances à jour dans Google Agenda des plans dont le contrôle n'est pas passé. */
export async function listSynced(
  db: D1Database,
  userId: string,
  today: string,
): Promise<TaskRow[]> {
  const res = await db
    .prepare(
      `SELECT tasks.* FROM tasks JOIN revision_plans ON revision_plans.id = tasks.plan_id
        WHERE tasks.user_id = ? AND tasks.calendar_state = 'synced' AND revision_plans.exam_date >= ?
        ORDER BY tasks.scheduled_start LIMIT 200`,
    )
    .bind(userId, today)
    .all<TaskRow>();
  return res.results;
}

/** Séance déplacée dans Google Agenda, sauf si Panel l'a modifiée depuis la lecture. */
export function followStatement(
  db: D1Database,
  row: TaskRow,
  s: SessionTime,
  tz: string,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE tasks SET scheduled_start = ?, scheduled_end = ?, estimated_minutes = ?, due_at = ?, updated_at = ?
        WHERE id = ? AND user_id = ? AND calendar_state = 'synced' AND updated_at = ?`,
    )
    .bind(
      iso(s.start),
      iso(s.end),
      Math.round((s.end - s.start) / 60_000),
      dueAt(s, tz),
      nowIso(),
      row.id,
      row.user_id,
      row.updated_at,
    );
}

/** Séance supprimée dans Google Agenda, sauf si Panel l'a modifiée depuis la lecture. */
export function forgetStatement(db: D1Database, row: TaskRow): D1PreparedStatement {
  return db
    .prepare(
      "DELETE FROM tasks WHERE id = ? AND user_id = ? AND calendar_state = 'synced' AND updated_at = ?",
    )
    .bind(row.id, row.user_id, row.updated_at);
}

/** Réserve la lecture de Google Agenda : `false` si elle a déjà eu lieu depuis `before`. */
export async function claimCalendarCheck(
  db: D1Database,
  userId: string,
  now: number,
  before: number,
): Promise<boolean> {
  const res = await db
    .prepare(
      'UPDATE revision_plans SET calendar_checked_at = ? WHERE user_id = ? AND calendar_checked_at <= ?',
    )
    .bind(now, userId, before)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

/** Google détaché : les séances restent dans Panel, plus rien n'est à envoyer ni à retirer. */
export function forgetCalendarStatements(db: D1Database, userId: string): D1PreparedStatement[] {
  return [
    db.prepare("DELETE FROM tasks WHERE user_id = ? AND calendar_state = 'removing'").bind(userId),
    db
      .prepare(
        `UPDATE tasks SET calendar_state = NULL, calendar_event_id = NULL
          WHERE user_id = ? AND plan_id IS NOT NULL`,
      )
      .bind(userId),
  ];
}
