import { PRIVACY_POLICY_VERSION, type Provider, type Role } from '@panel/shared';
import { nowIso, randomId } from './util';

export interface UserRow {
  id: string;
  display_name: string;
  role: Role;
  active: number;
  created_at: string;
  updated_at: string;
}

export interface IdentityRow {
  id: string;
  user_id: string;
  provider: Provider;
  provider_subject: string;
  label: string | null;
  data_enc: string | null;
  created_at: string;
  updated_at: string;
}

/** Contexte de chiffrement de `data_enc` : lie les données à leur compte et à leur méthode de connexion. */
export const identityContext = (i: { user_id: string; provider: Provider }) =>
  `identity:${i.provider}:${i.user_id}`;

export async function countUsers(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  return row?.n ?? 0;
}

export function getUser(db: D1Database, id: string): Promise<UserRow | null> {
  return db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
}

export function getIdentity(
  db: D1Database,
  userId: string,
  provider: Provider,
): Promise<IdentityRow | null> {
  return db
    .prepare('SELECT * FROM identities WHERE user_id = ? AND provider = ?')
    .bind(userId, provider)
    .first<IdentityRow>();
}

export function getIdentityBySubject(
  db: D1Database,
  provider: Provider,
  subject: string,
): Promise<IdentityRow | null> {
  return db
    .prepare('SELECT * FROM identities WHERE provider = ? AND provider_subject = ?')
    .bind(provider, subject)
    .first<IdentityRow>();
}

export async function listIdentities(db: D1Database, userId: string): Promise<IdentityRow[]> {
  const res = await db
    .prepare('SELECT * FROM identities WHERE user_id = ? ORDER BY created_at')
    .bind(userId)
    .all<IdentityRow>();
  return res.results;
}

/** Un compte tout juste créé (invitation, premier administrateur) démarre l'assistant de première connexion. */
export function insertUserStatement(
  db: D1Database,
  u: { id: string; displayName: string; role: Role },
): D1PreparedStatement {
  const now = nowIso();
  return db
    .prepare(
      `INSERT INTO users (id, display_name, role, active, created_at, updated_at, onboarding_status, onboarding_started_at, privacy_accepted_at, privacy_version)
       VALUES (?, ?, ?, 1, ?, ?, 'pending', ?, ?, ?)`,
    )
    .bind(u.id, u.displayName, u.role, now, now, now, now, PRIVACY_POLICY_VERSION);
}

export function insertIdentityStatement(
  db: D1Database,
  i: {
    userId: string;
    provider: Provider;
    subject: string;
    label: string | null;
    dataEnc: string | null;
  },
): D1PreparedStatement {
  const now = nowIso();
  return db
    .prepare(
      `INSERT INTO identities (id, user_id, provider, provider_subject, label, data_enc, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(randomId(), i.userId, i.provider, i.subject, i.label, i.dataEnc, now, now);
}

export async function updateIdentityData(
  db: D1Database,
  identityId: string,
  dataEnc: string | null,
  label?: string | null,
): Promise<void> {
  if (label !== undefined) {
    await db
      .prepare('UPDATE identities SET data_enc = ?, label = ?, updated_at = ? WHERE id = ?')
      .bind(dataEnc, label, nowIso(), identityId)
      .run();
  } else {
    await db
      .prepare('UPDATE identities SET data_enc = ?, updated_at = ? WHERE id = ?')
      .bind(dataEnc, nowIso(), identityId)
      .run();
  }
}

/**
 * Remplace `data_enc` seulement s'il n'a pas changé depuis sa lecture (`previous`). Retourne false si une
 * autre requête l'a modifié entre-temps, ou si l'identité a été supprimée.
 */
export async function replaceIdentityData(
  db: D1Database,
  identityId: string,
  previous: string | null,
  next: string,
): Promise<boolean> {
  const res = await db
    .prepare('UPDATE identities SET data_enc = ?, updated_at = ? WHERE id = ? AND data_enc IS ?')
    .bind(next, nowIso(), identityId, previous)
    .run();
  return (res.meta.changes ?? 0) === 1;
}

/** Violation de contrainte d'unicité D1/SQLite. */
export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message);
}
