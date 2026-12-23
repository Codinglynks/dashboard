import { z } from 'zod';

/** Nombre de contrôles qu'on peut fixer pour un objectif. */
export const GOAL_MAX_TESTS = 20;

/** Note (sur 20) au-dessus de laquelle un objectif est réparti sur plusieurs contrôles (Paramètres › Général). */
export const DEFAULT_GOAL_MAX_GRADE = 18;
export const goalMaxGradeSchema = z.number().min(1).max(20);

/** Matière et période d'un objectif : clés posées par l'interface (apps/web/src/edp/grade-goals.ts). */
export const gradeGoalKeySchema = z.object({
  /** Année scolaire et période, ex. `2026:A001` : les codes de période reviennent chaque année. */
  period: z
    .string()
    .regex(/^\d{4}:/, 'Période invalide')
    .max(60),
  subject: z.string().min(1).max(160),
});
export type GradeGoalKey = z.infer<typeof gradeGoalKeySchema>;

export const gradeGoalSchema = gradeGoalKeySchema.extend({
  /** Moyenne visée, toujours sur 20 (l'interface la convertit dans le barème choisi). */
  target: z.number().positive().max(20),
  /** Coefficient de chacun des prochains contrôles. */
  coef: z.number().min(0.1).max(100),
  /** Nombre de contrôles fixé à la main ; absent, Panel le choisit. */
  tests: z.number().int().min(1).max(GOAL_MAX_TESTS).optional(),
});
export type GradeGoal = z.infer<typeof gradeGoalSchema>;

export const gradeGoalStudentSchema = z.coerce.number().int().positive();
