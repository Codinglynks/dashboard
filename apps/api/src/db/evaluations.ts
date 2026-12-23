/** Évaluations Pronote cochées « Effectué » : gardées dans Panel, Pronote n'a pas de devoir à cocher. */

export async function listEvaluationsDone(db: D1Database, userId: string): Promise<Set<string>> {
  const { results } = await db
    .prepare('SELECT homework_ref FROM evaluations_done WHERE user_id = ?')
    .bind(userId)
    .all<{ homework_ref: string }>();
  return new Set(results.map((r) => r.homework_ref));
}

export function setEvaluationDone(
  db: D1Database,
  userId: string,
  homeworkRef: string,
  done: boolean,
): D1PreparedStatement {
  return db
    .prepare(
      done
        ? 'INSERT OR IGNORE INTO evaluations_done (user_id, homework_ref) VALUES (?, ?)'
        : 'DELETE FROM evaluations_done WHERE user_id = ? AND homework_ref = ?',
    )
    .bind(userId, homeworkRef);
}
