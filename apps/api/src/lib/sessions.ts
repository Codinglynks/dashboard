import type { Context } from 'hono';
import { ADMIN_UNLOCK_SEC, PRIVACY_POLICY_VERSION, type Role } from '@panel/shared';
import {
  ONBOARDING_SELECT,
  rowToHomePage,
  rowToOnboarding,
  type OnboardingColumns,
} from '../db/onboarding';
import type { Bindings } from '../env';
import { identityContext } from '../db/users';
import type { PasswordData } from '../services/accounts';
import type { AppEnv, AuthContext } from '../types';
import { clearCookie, readCookie, writeCookie } from './cookies';
import { decryptJson, randomToken, sha256Hex } from './crypto';
import { getIp, nowIso, nowSec } from './http';

export const SESSION_TTL_SEC = 14 * 24 * 3600;

interface SessionJoinRow extends OnboardingColumns {
  id: string;
  user_id: string;
  csrf_token: string;
  expires_at_ts: number;
  last_seen_ts: number;
  display_name: string;
  role: Role;
  active: number;
  avatar_updated_at: string | null;
  privacy_version: string | null;
  goal_max_grade: number;
  admin_unlocked_until_ts: number | null;
  admin_unlock_device_id: string | null;
  has_trusted_device: number;
  authenticated_at_ts: number;
  last_login_ts: number;
  admin_password_enc: string | null;
}

/**
 * Crée une session, pose les cookies `session` (HttpOnly) et `csrf` (HttpOnly, double-submit). `authenticatedAt` :
 * dernière vraie connexion, si la session en prolonge une autre (lib/recent-auth.ts).
 */
export async function createSession(
  c: Context<AppEnv>,
  userId: string,
  method: string,
  authenticatedAt?: number,
): Promise<{ csrfToken: string }> {
  const token = randomToken(32);
  const id = await sha256Hex(token);
  const csrfToken = randomToken(24);
  const now = nowSec();
  await c.env.DB.prepare(
    `INSERT INTO sessions (id, user_id, csrf_token, method, created_at_ts, expires_at_ts, last_seen_ts, ip, user_agent, reauth_at_ts)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      userId,
      csrfToken,
      method,
      now,
      now + SESSION_TTL_SEC,
      now,
      getIp(c),
      (c.req.header('User-Agent') ?? '').slice(0, 200),
      authenticatedAt ?? null,
    )
    .run();
  await c.env.DB.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?')
    .bind(nowIso(), userId)
    .run();
  writeCookie(c, 'session', token, SESSION_TTL_SEC);
  writeCookie(c, 'csrf', csrfToken, SESSION_TTL_SEC);
  return { csrfToken };
}

/** Double authentification active ; des données illisibles valent « inactive » (l'accès reste bloqué). */
async function hasTotp(
  env: Bindings,
  userId: string,
  passwordEnc: string | null,
): Promise<boolean> {
  if (!passwordEnc) return false;
  try {
    return (
      (
        await decryptJson<PasswordData>(
          env,
          identityContext({ user_id: userId, provider: 'password' }),
          passwordEnc,
        )
      ).totp?.enabled === true
    );
  } catch {
    return false;
  }
}

/** Résout la session du cookie ; null si absente, expirée ou si le compte est désactivé. */
export async function resolveSession(c: Context<AppEnv>): Promise<AuthContext | null> {
  const token = readCookie(c, 'session');
  if (!token || token.length > 200) return null;
  const id = await sha256Hex(token);
  const now = nowSec();
  const row = await c.env.DB.prepare(
    `SELECT s.id, s.user_id, s.csrf_token, s.expires_at_ts, s.last_seen_ts,
            u.display_name, u.role, u.active, u.privacy_version, u.goal_max_grade, ${ONBOARDING_SELECT},
            (SELECT updated_at FROM user_avatars WHERE user_id = u.id) AS avatar_updated_at,
            (SELECT MAX(created_at_ts) FROM sessions WHERE user_id = u.id) AS last_login_ts,
            s.admin_unlocked_until_ts, s.admin_unlock_device_id,
            (u.role = 'admin' AND EXISTS (SELECT 1 FROM trusted_devices WHERE user_id = u.id)) AS has_trusted_device,
            COALESCE(s.reauth_at_ts, s.created_at_ts) AS authenticated_at_ts,
            CASE WHEN u.role = 'admin' THEN
              (SELECT data_enc FROM identities WHERE user_id = u.id AND provider = 'password')
            END AS admin_password_enc
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`,
  )
    .bind(id)
    .first<SessionJoinRow>();
  if (!row || row.expires_at_ts <= now || row.active !== 1) return null;
  // Évite une écriture D1 à chaque requête : l'activité est enregistrée à la minute près.
  if (now - row.last_seen_ts >= 60) {
    c.executionCtx.waitUntil(
      c.env.DB.batch([
        c.env.DB.prepare('UPDATE sessions SET last_seen_ts = ? WHERE id = ?').bind(now, id),
        c.env.DB.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(
          nowIso(),
          row.user_id,
        ),
      ]).then(() => undefined),
    );
  }
  const adminUnlocked = row.role === 'admin' && (row.admin_unlocked_until_ts ?? 0) > now;
  return {
    userId: row.user_id,
    displayName: row.display_name,
    role: row.role,
    onboarding: rowToOnboarding(row),
    homePage: rowToHomePage(row),
    goalMaxGrade: row.goal_max_grade,
    avatarVersion: row.avatar_updated_at,
    lastLoginTs: row.last_login_ts,
    privacyAccepted: row.privacy_version === PRIVACY_POLICY_VERSION,
    totpSetupRequired:
      row.role === 'admin' && !(await hasTotp(c.env, row.user_id, row.admin_password_enc)),
    adminUnlockedUntil: adminUnlocked ? row.admin_unlocked_until_ts : null,
    adminUnlockedByDevice: adminUnlocked && row.admin_unlock_device_id !== null,
    hasTrustedDevice: row.has_trusted_device === 1,
    authenticatedAt: row.authenticated_at_ts,
    sessionId: row.id,
    csrfToken: row.csrf_token,
  };
}

/** Mot de passe confirmé : les actions sensibles sont permises un moment (lib/recent-auth.ts). */
export async function markReauthenticated(db: D1Database, sessionId: string): Promise<void> {
  await db
    .prepare('UPDATE sessions SET reauth_at_ts = ? WHERE id = ?')
    .bind(nowSec(), sessionId)
    .run();
}

/** Reprend une connexion plus récente du même compte, faite dans l'application Android. */
export async function extendRecentAuth(
  db: D1Database,
  sessionId: string,
  authenticatedAt: number,
): Promise<void> {
  await db
    .prepare(
      `UPDATE sessions SET reauth_at_ts = MAX(COALESCE(reauth_at_ts, created_at_ts), ?)
        WHERE id = ?`,
    )
    .bind(authenticatedAt, sessionId)
    .run();
}

/** Déverrouille le panel Admin pour cette session uniquement, après un code TOTP. */
export async function unlockAdmin(db: D1Database, sessionId: string): Promise<void> {
  await db
    .prepare(
      'UPDATE sessions SET admin_unlocked_until_ts = ?, admin_unlock_device_id = NULL WHERE id = ?',
    )
    .bind(nowSec() + ADMIN_UNLOCK_SEC, sessionId)
    .run();
}

/** Même chose avec un appareil de confiance ; faux s'il vient d'être retiré. */
export async function unlockAdminWithDevice(
  db: D1Database,
  sessionId: string,
  deviceId: string,
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE sessions SET admin_unlocked_until_ts = ?, admin_unlock_device_id = ?
        WHERE id = ? AND EXISTS (SELECT 1 FROM trusted_devices WHERE id = ?)`,
    )
    .bind(nowSec() + ADMIN_UNLOCK_SEC, deviceId, sessionId, deviceId)
    .run();
  return res.meta.changes === 1;
}

/** Reverrouille le panel Admin de cette session, quand on le quitte. */
export async function lockAdminSession(db: D1Database, sessionId: string): Promise<void> {
  await db
    .prepare(
      'UPDATE sessions SET admin_unlocked_until_ts = NULL, admin_unlock_device_id = NULL WHERE id = ?',
    )
    .bind(sessionId)
    .run();
}

/** Reverrouille le panel Admin sur toutes les sessions du compte. */
export async function lockAdmin(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare(
      'UPDATE sessions SET admin_unlocked_until_ts = NULL, admin_unlock_device_id = NULL WHERE user_id = ?',
    )
    .bind(userId)
    .run();
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const token = readCookie(c, 'session');
  if (token) {
    const id = await sha256Hex(token);
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(id),
      c.env.DB.prepare('DELETE FROM push_subscriptions WHERE session_id = ?').bind(id),
    ]);
  }
  clearCookie(c, 'session');
  clearCookie(c, 'csrf');
}

/** Ferme les sessions du compte (sauf `exceptSessionId`) et coupe les notifications de leurs appareils. */
export async function revokeUserSessions(
  db: D1Database,
  userId: string,
  exceptSessionId?: string,
): Promise<void> {
  const except = exceptSessionId ?? '';
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(userId, except),
    db
      .prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND session_id != ?')
      .bind(userId, except),
  ]);
}
