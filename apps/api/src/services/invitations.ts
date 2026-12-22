import type { Role } from '@panel/shared';
import type { Bindings } from '../env';
import { randomId, randomToken, sha256Hex } from '../lib/crypto';
import { nowSec } from '../lib/http';

export const INVITE_TTL_SEC = 72 * 3600;
export const RESET_TTL_SEC = 24 * 3600;

export interface InvitationRow {
  id: string;
  token_hash: string;
  kind: 'invite' | 'reset';
  target_user_id: string | null;
  role: Role;
  note: string | null;
  created_by: string | null;
  created_at_ts: number;
  expires_at_ts: number;
  used_at_ts: number | null;
  used_by: string | null;
}

export async function createInvitation(
  env: Bindings,
  input: {
    kind: 'invite' | 'reset';
    createdBy: string | null;
    role?: Role;
    note?: string | null;
    targetUserId?: string | null;
    ttlSec?: number;
  },
): Promise<{ id: string; token: string; expiresAtTs: number }> {
  const token = randomToken(32);
  const id = randomId();
  const now = nowSec();
  const ttl = input.ttlSec ?? (input.kind === 'invite' ? INVITE_TTL_SEC : RESET_TTL_SEC);
  await env.DB.prepare(
    `INSERT INTO invitations (id, token_hash, kind, target_user_id, role, note, created_by, created_at_ts, expires_at_ts)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      await sha256Hex(token),
      input.kind,
      input.targetUserId ?? null,
      input.role ?? 'user',
      input.note ?? null,
      input.createdBy,
      now,
      now + ttl,
    )
    .run();
  return { id, token, expiresAtTs: now + ttl };
}

/**
 * Retourne l'invitation si elle existe, n'est pas utilisée et n'a pas expiré. Un lien créé par un
 * administrateur n'est valable que tant qu'il est actif et administrateur.
 */
export async function findValidInvitation(
  env: Bindings,
  token: string,
): Promise<InvitationRow | null> {
  const row = await env.DB.prepare(
    `SELECT i.* FROM invitations i LEFT JOIN users u ON u.id = i.created_by
      WHERE i.token_hash = ? AND (i.created_by IS NULL OR (u.active = 1 AND u.role = 'admin'))`,
  )
    .bind(await sha256Hex(token))
    .first<InvitationRow>();
  if (!row || row.used_at_ts !== null || row.expires_at_ts <= nowSec()) return null;
  return row;
}

/** Réserve atomiquement l'invitation (usage unique). Retourne false si déjà consommée. */
export async function claimInvitation(env: Bindings, id: string): Promise<boolean> {
  const res = await env.DB.prepare(
    'UPDATE invitations SET used_at_ts = ? WHERE id = ? AND used_at_ts IS NULL AND expires_at_ts > ?',
  )
    .bind(nowSec(), id, nowSec())
    .run();
  return (res.meta.changes ?? 0) === 1;
}

/** Liens encore utilisables créés par un compte : retirés quand il n'est plus administrateur actif. */
export function revokeInvitationsByStatement(db: D1Database, userId: string): D1PreparedStatement {
  return db
    .prepare('DELETE FROM invitations WHERE created_by = ? AND used_at_ts IS NULL')
    .bind(userId);
}

/** Liens de réinitialisation encore utilisables d'un compte (nouveau lien émis, mot de passe changé). */
export async function revokeResetLinks(env: Bindings, userId: string): Promise<void> {
  await env.DB.prepare(
    "DELETE FROM invitations WHERE kind = 'reset' AND target_user_id = ? AND used_at_ts IS NULL",
  )
    .bind(userId)
    .run();
}

export async function releaseInvitation(env: Bindings, id: string): Promise<void> {
  await env.DB.prepare('UPDATE invitations SET used_at_ts = NULL WHERE id = ?').bind(id).run();
}

export async function markInvitationUsedBy(
  env: Bindings,
  id: string,
  userId: string,
): Promise<void> {
  await env.DB.prepare('UPDATE invitations SET used_by = ? WHERE id = ?').bind(userId, id).run();
}
