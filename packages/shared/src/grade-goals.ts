import { z } from 'zod';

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
  /** Coefficient du prochain contrôle. */
  coef: z.number().min(0.1).max(100),
});
export type GradeGoal = z.infer<typeof gradeGoalSchema>;

export const gradeGoalStudentSchema = z.coerce.number().int().positive();
