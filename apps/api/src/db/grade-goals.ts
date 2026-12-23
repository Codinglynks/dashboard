import type { GradeGoal, GradeGoalKey } from '@panel/shared';
import type { Bindings } from '../env';
import { decryptJson, encryptJson } from '../lib/crypto';
import { nowIso } from '../lib/http';

export type GoalSchool = 'ecoledirecte' | 'pronote';

/** Élève d'un compte : chaque objectif lui est propre (compte parent). */
export interface GoalOwner {
  userId: string;
  school: GoalSchool;
  studentId: number;
}

/** Contenu chiffré d'une ligne `grade_goals`. */
type StoredGoal = Omit<GradeGoal, keyof GradeGoalKey>;

export const goalContext = (userId: string) => `grade-goal:${userId}`;

export async function listGradeGoals(env: Bindings, owner: GoalOwner): Promise<GradeGoal[]> {
  const rows = await env.DB.prepare(
    'SELECT period, subject, data_enc FROM grade_goals WHERE user_id = ? AND school = ? AND student_id = ?',
  )
    .bind(owner.userId, owner.school, String(owner.studentId))
    .all<{ period: string; subject: string; data_enc: string }>();
  return Promise.all(
    rows.results.map(async ({ period, subject, data_enc }) => ({
      ...(await decryptJson<StoredGoal>(env, goalContext(owner.userId), data_enc)),
      period,
      subject,
    })),
  );
}

export async function saveGradeGoal(
  env: Bindings,
  owner: GoalOwner,
  { period, subject, target, coef, tests }: GradeGoal,
): Promise<void> {
  const data: StoredGoal = { target, coef, tests };
  await env.DB.prepare(
    `INSERT INTO grade_goals (user_id, school, student_id, period, subject, data_enc, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, school, student_id, period, subject)
       DO UPDATE SET data_enc = excluded.data_enc, updated_at = excluded.updated_at`,
  )
    .bind(
      owner.userId,
      owner.school,
      String(owner.studentId),
      period,
      subject,
      await encryptJson(env, goalContext(owner.userId), data),
      nowIso(),
    )
    .run();
}

export async function deleteGradeGoal(
  env: Bindings,
  owner: GoalOwner,
  { period, subject }: GradeGoalKey,
): Promise<void> {
  await env.DB.prepare(
    `DELETE FROM grade_goals
      WHERE user_id = ? AND school = ? AND student_id = ? AND period = ? AND subject = ?`,
  )
    .bind(owner.userId, owner.school, String(owner.studentId), period, subject)
    .run();
}

/** Compte scolaire détaché : ses objectifs partent avec lui. */
export function clearGradeGoalsStatement(
  db: D1Database,
  userId: string,
  school: GoalSchool,
): D1PreparedStatement {
  return db
    .prepare('DELETE FROM grade_goals WHERE user_id = ? AND school = ?')
    .bind(userId, school);
}
