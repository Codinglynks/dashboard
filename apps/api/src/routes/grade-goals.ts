import type { Context, Hono } from 'hono';
import { gradeGoalKeySchema, gradeGoalSchema, gradeGoalStudentSchema } from '@panel/shared';
import {
  deleteGradeGoal,
  type GoalOwner,
  type GoalSchool,
  listGradeGoals,
  saveGradeGoal,
} from '../db/grade-goals';
import { badRequest, notFound, parseJson } from '../lib/http';
import { auth } from '../lib/middleware';
import { enforceRateLimit } from '../lib/ratelimit';
import type { AppEnv } from '../types';

type Ctx = Context<AppEnv>;

/**
 * Objectifs de moyenne d'un élève, montés sous /api/ecoledirecte et /api/pronote. Aucun appel à École Directe
 * ni à Pronote : ils restent lisibles et modifiables quand la session a expiré. `studentIds` donne les élèves
 * du compte rattaché (404 s'il ne l'est pas).
 */
export function gradeGoalRoutes(
  routes: Hono<AppEnv>,
  school: GoalSchool,
  studentIds: (c: Ctx) => Promise<number[]>,
): void {
  const owner = async (c: Ctx): Promise<GoalOwner> => {
    const studentId = gradeGoalStudentSchema.safeParse(c.req.param('studentId'));
    if (!studentId.success) throw badRequest('Élève invalide', 'invalid_student');
    if (!(await studentIds(c)).includes(studentId.data)) throw notFound('Élève introuvable');
    return { userId: auth(c).userId, school, studentId: studentId.data };
  };
  const limitWrites = (c: Ctx) => enforceRateLimit(c.env.DB, `goals:${auth(c).userId}`, 120, 600);

  routes.get('/goals/:studentId', async (c) =>
    c.json({ goals: await listGradeGoals(c.env, await owner(c)) }),
  );

  routes.put('/goals/:studentId', async (c) => {
    await limitWrites(c);
    const goal = await parseJson(c, gradeGoalSchema);
    await saveGradeGoal(c.env, await owner(c), goal);
    return c.json({ ok: true });
  });

  routes.delete('/goals/:studentId', async (c) => {
    await limitWrites(c);
    const key = gradeGoalKeySchema.safeParse(c.req.query());
    if (!key.success) throw badRequest('Paramètres invalides', 'invalid_query');
    await deleteGradeGoal(c.env, await owner(c), key.data);
    return c.json({ ok: true });
  });
}
