import type { Bindings } from '../env';
import { clearGradeGoalsStatement } from '../db/grade-goals';
import { forgetCalendarStatements } from '../db/revision';
import type { IdentityRow } from '../db/users';
import { revokeToken } from '../integrations/google/oauth';
import { readGoogleData } from '../integrations/google/tokens';

/** Retire l'accès de Panel côté Google (au mieux : un échec n'empêche pas de détacher le compte). */
export async function revokeGoogleAccess(env: Bindings, identity: IdentityRow): Promise<void> {
  const data = await readGoogleData(env, identity).catch(() => null);
  const token = data?.refreshToken ?? data?.accessToken;
  if (token) await revokeToken(token);
}

/** En-têtes de mails et libellés en cache, état de synchronisation Gmail, lien des séances de révision avec l'agenda. */
export function clearGoogleStatements(db: D1Database, userId: string): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM gmail_messages WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM gmail_replies WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM gmail_labels WHERE user_id = ?').bind(userId),
    db.prepare("DELETE FROM sync_state WHERE user_id = ? AND kind = 'gmail'").bind(userId),
    ...forgetCalendarStatements(db, userId),
  ];
}

/** Détache une méthode de connexion et supprime les données qui en venaient. */
export async function unlinkIdentity(env: Bindings, identity: IdentityRow): Promise<void> {
  const db = env.DB;
  const userId = identity.user_id;
  if (identity.provider === 'google') await revokeGoogleAccess(env, identity);
  const statements = [db.prepare('DELETE FROM identities WHERE id = ?').bind(identity.id)];
  if (identity.provider === 'google') statements.push(...clearGoogleStatements(db, userId));
  if (identity.provider === 'ecoledirecte') {
    statements.push(
      db.prepare('DELETE FROM ed_grades WHERE user_id = ?').bind(userId),
      db.prepare('DELETE FROM ed_cache WHERE user_id = ?').bind(userId),
      clearGradeGoalsStatement(db, userId, 'ecoledirecte'),
      db.prepare("DELETE FROM sync_state WHERE user_id = ? AND kind = 'ecoledirecte'").bind(userId),
    );
  }
  await db.batch(statements);
}
