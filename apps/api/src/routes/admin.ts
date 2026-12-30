import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  ADMIN_UNLOCK_SEC,
  adminUnlockSchema,
  androidMinimumSchema,
  announcementCreateSchema,
  announcementQuerySchema,
  announcementUpdateSchema,
  compareAndroidVersions,
  deviceUnlockOptionsSchema,
  deviceUnlockSchema,
  IDLE_ONBOARDING,
  inviteSchema,
  ONBOARDING_STATUSES,
  logQuerySchema,
  reduceOnboarding,
  roleChangeSchema,
  type AdminAndroidMinimum,
  type AdminAnnouncementDto,
  type AdminAnnouncementsResponse,
  type AdminInvitation,
  type AdminUser,
  type AuditEntryDto,
  type DeviceUnlockResponse,
  type LinkResponse,
  type LogEntryDto,
  type Provider,
  type Role,
  type SyncStatusDto,
} from '@panel/shared';
import { saveOnboarding } from '../db/onboarding';
import { getIdentity, getUser, listIdentities } from '../db/users';
import { rememberRefreshToken } from '../lib/app-refresh';
import {
  badRequest,
  conflict,
  getIp,
  HttpError,
  nowIso,
  notFound,
  parseJson,
  validate,
} from '../lib/http';
import { logEvent } from '../lib/logger';
import { assertAdminUnlocked, auth, requireAdmin } from '../lib/middleware';
import { appOrigin } from '../lib/origin';
import { enforceRateLimit, POLICIES } from '../lib/ratelimit';
import {
  lockAdminSession,
  revokeUserSessions,
  unlockAdmin,
  unlockAdminWithDevice,
} from '../lib/sessions';
import { consumeTotp } from '../services/accounts';
import { readAndroidManifest, readAndroidMinimum, writeAndroidMinimum } from '../services/android';
import {
  announcementStatus,
  compareAdminAnnouncements,
  toAnnouncementDto,
  type AnnouncementRow,
} from '../services/announcements';
import {
  createInvitation,
  revokeInvitationsByStatement,
  revokeResetLinks,
} from '../services/invitations';
import {
  DeviceError,
  removeAllTrustedDevices,
  unlockOptions,
  verifyUnlock,
} from '../services/trusted-devices';
import { revokeGoogleAccess, unlinkIdentity } from '../services/unlink';
import type { AppEnv } from '../types';

/**
 * Administration : gestion des comptes, invitations, logs techniques, audit.
 * L'admin ne voit JAMAIS le contenu des données utilisateur (tâches, mails, agenda, notes) :
 * aucun endpoint ci-dessous ne lit ces tables. Seules des métadonnées de compte sont exposées.
 */
export const adminRoutes = new Hono<AppEnv>();
adminRoutes.use('*', requireAdmin);

/** Accessibles sans code : le verrou lui-même et les invitations (sauf inviter un administrateur). */
const OPEN_PATH = /^\/api\/admin\/(unlock(\/device(\/options)?)?|lock|invitations(\/[^/]+)?)$/;
adminRoutes.use('*', async (c, next) => {
  if (!OPEN_PATH.test(c.req.path)) assertAdminUnlocked(c);
  return next();
});

type Ctx = Context<AppEnv>;

function limitDeviceUnlocks(c: Ctx): Promise<void> {
  const { limit, windowSec } = POLICIES.adminDevice;
  return enforceRateLimit(c.env.DB, `admin:device:${auth(c).userId}`, limit, windowSec);
}

async function audit(
  c: Ctx,
  action: string,
  targetUserId: string | null,
  detail?: Record<string, unknown>,
): Promise<void> {
  await c.env.DB.prepare(
    'INSERT INTO audit_log (created_at, actor_id, action, target_user_id, detail, ip) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(
      nowIso(),
      auth(c).userId,
      action,
      targetUserId,
      detail ? JSON.stringify(detail) : null,
      getIp(c),
    )
    .run();
}

/**
 * Condition ajoutée à l'écriture elle-même (paramètre : le compte visé) : il reste un autre administrateur actif, ou ce
 * compte n'en était pas un. Vérifiée à part, deux requêtes simultanées pourraient retirer les deux derniers.
 */
const KEEPS_AN_ADMIN = `(role != 'admin' OR active != 1 OR EXISTS
  (SELECT 1 FROM users AS o WHERE o.role = 'admin' AND o.active = 1 AND o.id != ?))`;

// --- Déverrouillage --------------------------------------------------------------------------

/** Deuxième demande du code TOTP, propre au panel Admin : ouvre toutes ses rubriques pour cette session. */
adminRoutes.post('/unlock', async (c) => {
  const a = auth(c);
  await enforceRateLimit(
    c.env.DB,
    `mfa:user:${a.userId}`,
    POLICIES.mfa.limit,
    POLICIES.mfa.windowSec,
  );
  const { code } = await parseJson(c, adminUnlockSchema);
  try {
    await consumeTotp(c.env, a.userId, code);
  } catch (err) {
    logEvent(c, {
      level: 'warn',
      category: 'admin',
      event: 'admin_unlock_failed',
      userId: a.userId,
      detail: { reason: err instanceof HttpError ? err.code : 'internal_error' },
    });
    throw err;
  }
  await unlockAdmin(c.env.DB, a.sessionId);
  await audit(c, 'admin_unlocked', null);
  return c.json({ ok: true, adminUnlockSeconds: ADMIN_UNLOCK_SEC });
});

/** Même ouverture avec un appareil de confiance : défi à signer, après l'empreinte ou le code de l'appareil. */
adminRoutes.post('/unlock/device/options', async (c) => {
  const a = auth(c);
  await limitDeviceUnlocks(c);
  const { deviceId } = await parseJson(c, deviceUnlockOptionsSchema);
  return c.json(await unlockOptions(c, { id: a.userId, sessionId: a.sessionId }, deviceId));
});

adminRoutes.post('/unlock/device', async (c) => {
  const a = auth(c);
  await limitDeviceUnlocks(c);
  const { credential } = await parseJson(c, deviceUnlockSchema);
  let deviceId: string;
  try {
    deviceId = await verifyUnlock(c, { id: a.userId, sessionId: a.sessionId }, credential);
  } catch (err) {
    logEvent(c, {
      level: 'warn',
      category: 'admin',
      event: 'admin_unlock_failed',
      userId: a.userId,
      detail: {
        method: 'device',
        reason:
          err instanceof DeviceError
            ? err.reason
            : err instanceof HttpError
              ? err.code
              : 'internal_error',
      },
    });
    throw err;
  }
  if (!(await unlockAdminWithDevice(c.env.DB, a.sessionId, deviceId))) {
    throw notFound('Cet appareil n’est plus un appareil de confiance.', 'device_not_trusted');
  }
  await audit(c, 'admin_unlocked', null, { device: deviceId });
  return c.json({
    ok: true,
    adminUnlockSeconds: ADMIN_UNLOCK_SEC,
    deviceId,
  } satisfies DeviceUnlockResponse);
});

/** Reverrouille cette session : appelé en quittant le panel Admin ouvert avec un appareil de confiance. */
adminRoutes.post('/lock', async (c) => {
  await lockAdminSession(c.env.DB, auth(c).sessionId);
  return c.json({ ok: true });
});

// --- Rechargement des clients ----------------------------------------------------------------

/** Ordre de rechargement : tous les clients ouverts rechargent la page à leur prochaine requête. */
adminRoutes.post('/refresh', async (c) => {
  const token = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO app_state (key, value, updated_at) VALUES ('refresh_token', ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  )
    .bind(token, nowIso())
    .run();
  rememberRefreshToken(token);
  await audit(c, 'app_refresh', null);
  return c.json({ ok: true });
});

// --- Application Android ----------------------------------------------------------------------

adminRoutes.get('/android-minimum', async (c) => {
  const [version, release] = await Promise.all([
    readAndroidMinimum(c.env.DB),
    readAndroidManifest(c.env, 'release'),
  ]);
  return c.json({ version, published: release?.versionName ?? null } satisfies AdminAndroidMinimum);
});

/** Refuse une version pas encore publiée : les applications seraient bloquées sans mise à jour à installer. */
adminRoutes.put('/android-minimum', async (c) => {
  const { version } = await parseJson(c, androidMinimumSchema);
  if (version !== null) {
    const release = await readAndroidManifest(c.env, 'release');
    if (!release) throw conflict('Aucune version Android n’est publiée.', 'android_unpublished');
    if (compareAndroidVersions(release.versionName, version) < 0) {
      throw conflict(
        `La version ${version} n’est pas publiée : la dernière est la ${release.versionName}.`,
        'android_unpublished',
      );
    }
  }
  await writeAndroidMinimum(c.env.DB, version);
  await audit(c, 'android_minimum', null, { version });
  return c.json({ ok: true });
});

// --- Comptes ---------------------------------------------------------------------------------

adminRoutes.get('/users', async (c) => {
  const users = await c.env.DB.prepare(
    `SELECT id, display_name, role, active, created_at, onboarding_status, last_seen_at,
            privacy_accepted_at, privacy_version
       FROM users ORDER BY created_at`,
  ).all<{
    id: string;
    display_name: string;
    role: Role;
    active: number;
    created_at: string;
    onboarding_status: string;
    last_seen_at: string | null;
    privacy_accepted_at: string | null;
    privacy_version: string | null;
  }>();
  // Colonnes d'identité NON sensibles uniquement (jamais data_enc).
  const identities = await c.env.DB.prepare(
    'SELECT id, user_id, provider, label, created_at FROM identities ORDER BY created_at',
  ).all<{
    id: string;
    user_id: string;
    provider: Provider;
    label: string | null;
    created_at: string;
  }>();
  const out: AdminUser[] = users.results.map((u) => ({
    id: u.id,
    displayName: u.display_name,
    role: u.role,
    active: u.active === 1,
    createdAt: u.created_at,
    onboardingStatus: ONBOARDING_STATUSES.find((s) => s === u.onboarding_status) ?? 'idle',
    lastSeenAt: u.last_seen_at,
    privacyAcceptedAt: u.privacy_accepted_at,
    privacyVersion: u.privacy_version,
    identities: identities.results
      .filter((i) => i.user_id === u.id)
      .map((i) => ({ id: i.id, provider: i.provider, label: i.label, createdAt: i.created_at })),
  }));
  return c.json({ users: out });
});

async function targetUser(c: Ctx) {
  const user = await getUser(c.env.DB, c.req.param('id') ?? '');
  if (!user) throw notFound('Utilisateur introuvable');
  return user;
}

adminRoutes.post('/users/:id/deactivate', async (c) => {
  const user = await targetUser(c);
  if (user.id === auth(c).userId)
    throw conflict('Vous ne pouvez pas vous désactiver vous-même', 'self_action');
  const res = await c.env.DB.prepare(
    `UPDATE users SET active = 0, updated_at = ? WHERE id = ? AND ${KEEPS_AN_ADMIN}`,
  )
    .bind(nowIso(), user.id, user.id)
    .run();
  if (res.meta.changes === 0) {
    throw conflict('Impossible de désactiver le dernier administrateur actif', 'last_admin');
  }
  await revokeInvitationsByStatement(c.env.DB, user.id).run();
  await revokeUserSessions(c.env.DB, user.id);
  await audit(c, 'user_deactivated', user.id);
  return c.json({ ok: true });
});

/**
 * Suppression définitive du compte. Irréversible : les lignes liées (identités, sessions, tâches, notes,
 * données École Directe et Gmail, paramètres, invitations ciblées) partent par ON DELETE CASCADE.
 * La photo (`user_avatars`) n'a pas de cascade : elle est effacée explicitement, dans le même batch.
 * Le journal d'audit conserve la trace de l'action (identifiant seul, sans le nom).
 */
adminRoutes.delete('/users/:id', async (c) => {
  const user = await targetUser(c);
  if (user.id === auth(c).userId)
    throw conflict('Vous ne pouvez pas supprimer votre propre compte', 'self_action');
  // Désactivé d'abord, sous condition : la suite ne concerne plus un administrateur actif.
  const res = await c.env.DB.prepare(
    `UPDATE users SET active = 0 WHERE id = ? AND ${KEEPS_AN_ADMIN}`,
  )
    .bind(user.id, user.id)
    .run();
  if (res.meta.changes === 0) {
    throw conflict('Impossible de supprimer le dernier administrateur actif', 'last_admin');
  }
  const google = await getIdentity(c.env.DB, user.id, 'google');
  if (google) await revokeGoogleAccess(c.env, google);
  await c.env.DB.batch([
    // Avant le compte : ses liens d'invitation lui survivraient (created_by passe à NULL).
    revokeInvitationsByStatement(c.env.DB, user.id),
    c.env.DB.prepare('DELETE FROM user_avatars WHERE user_id = ?').bind(user.id),
    c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);
  await audit(c, 'user_deleted', user.id);
  return c.json({ ok: true });
});

adminRoutes.post('/users/:id/reactivate', async (c) => {
  const user = await targetUser(c);
  await c.env.DB.prepare('UPDATE users SET active = 1, updated_at = ? WHERE id = ?')
    .bind(nowIso(), user.id)
    .run();
  await audit(c, 'user_reactivated', user.id);
  return c.json({ ok: true });
});

adminRoutes.patch('/users/:id/role', async (c) => {
  const user = await targetUser(c);
  const { role } = await parseJson(c, roleChangeSchema);
  if (user.role === role) return c.json({ ok: true });
  const res = await c.env.DB.prepare(
    `UPDATE users SET role = ?, updated_at = ? WHERE id = ? AND ${KEEPS_AN_ADMIN}`,
  )
    .bind(role, nowIso(), user.id, user.id)
    .run();
  if (res.meta.changes === 0) {
    throw conflict('Impossible de retirer le rôle du dernier administrateur actif', 'last_admin');
  }
  // Sans effet pour un nouvel administrateur : il n'a encore créé aucun lien.
  await revokeInvitationsByStatement(c.env.DB, user.id).run();
  // Une session ouverte avant le changement ne doit pas hériter des nouveaux droits.
  await revokeUserSessions(c.env.DB, user.id);
  await removeAllTrustedDevices(c.env.DB, user.id);
  await audit(c, 'role_changed', user.id, { from: user.role, to: role });
  return c.json({ ok: true });
});

/**
 * Réinitialisation de mot de passe : l'admin ne choisit ni ne voit aucun mot de passe.
 * Il obtient un lien à usage unique (24 h) à transmettre à la personne.
 */
adminRoutes.post('/users/:id/reset-password', async (c) => {
  const user = await targetUser(c);
  // Un seul lien valable à la fois.
  await revokeResetLinks(c.env, user.id);
  const inv = await createInvitation(c.env, {
    kind: 'reset',
    createdBy: auth(c).userId,
    targetUserId: user.id,
  });
  await audit(c, 'password_reset_issued', user.id);
  return c.json({
    url: `${appOrigin(c)}/invite/${inv.token}`,
    expiresAt: new Date(inv.expiresAtTs * 1000).toISOString(),
  } satisfies LinkResponse);
});

/**
 * Relance l'assistant de première connexion d'un compte : il s'affichera à sa prochaine visite (la session relit
 * `users` à chaque requête, elle n'est pas fermée). La page d'accueil choisie est conservée.
 */
adminRoutes.post('/users/:id/onboarding/reset', async (c) => {
  const user = await targetUser(c);
  if (user.active !== 1) throw conflict('Ce compte est désactivé', 'user_inactive');
  const now = nowIso();
  await saveOnboarding(
    c.env.DB,
    user.id,
    reduceOnboarding(IDLE_ONBOARDING, { type: 'restart' }, now),
  );
  await audit(c, 'onboarding_reset', user.id);
  return c.json({ ok: true });
});

/**
 * Redemande l'acceptation de la politique de confidentialité. Effet immédiat : l'acceptation est relue sur
 * `users` à chaque requête, la page d'acceptation s'affiche donc à la prochaine requête du client. La date
 * de l'ancienne acceptation reste dans les journaux (`privacy_accepted`).
 */
adminRoutes.post('/users/:id/privacy/reset', async (c) => {
  const user = await targetUser(c);
  if (user.active !== 1) throw conflict('Ce compte est désactivé', 'user_inactive');
  await c.env.DB.prepare(
    'UPDATE users SET privacy_accepted_at = NULL, privacy_version = NULL, updated_at = ? WHERE id = ?',
  )
    .bind(nowIso(), user.id)
    .run();
  await audit(c, 'privacy_reset', user.id);
  return c.json({ ok: true });
});

/** Même chose pour tous les comptes, administrateur courant compris. */
adminRoutes.post('/privacy/reset', async (c) => {
  await c.env.DB.prepare(
    'UPDATE users SET privacy_accepted_at = NULL, privacy_version = NULL, updated_at = ?',
  )
    .bind(nowIso())
    .run();
  await audit(c, 'privacy_reset_all', null);
  return c.json({ ok: true });
});

adminRoutes.delete('/users/:id/identities/:identityId', async (c) => {
  const user = await targetUser(c);
  const identities = await listIdentities(c.env.DB, user.id);
  const identity = identities.find((i) => i.id === c.req.param('identityId'));
  if (!identity) throw notFound('Identité introuvable');
  if (identities.length <= 1) {
    throw conflict(
      "Impossible de délier la dernière méthode de connexion de l'utilisateur",
      'last_identity',
    );
  }
  await unlinkIdentity(c.env, identity);
  await revokeUserSessions(c.env.DB, user.id);
  await audit(c, 'identity_unlinked', user.id, { provider: identity.provider });
  return c.json({ ok: true });
});

// --- Invitations -----------------------------------------------------------------------------

adminRoutes.post('/invitations', async (c) => {
  const input = await parseJson(c, inviteSchema);
  // Un nouvel administrateur choisirait son propre code : sans cette vérification, le verrou serait contournable.
  if (input.role === 'admin') assertAdminUnlocked(c);
  const inv = await createInvitation(c.env, {
    kind: 'invite',
    createdBy: auth(c).userId,
    role: input.role,
    note: input.note ?? null,
    ttlSec: input.ttlHours * 3600,
  });
  await audit(c, 'invitation_created', null, { role: input.role });
  return c.json(
    {
      url: `${appOrigin(c)}/invite/${inv.token}`,
      expiresAt: new Date(inv.expiresAtTs * 1000).toISOString(),
    } satisfies LinkResponse,
    201,
  );
});

adminRoutes.get('/invitations', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT i.id, i.kind, i.role, i.note, i.created_at_ts, i.expires_at_ts, u.display_name AS target_name
       FROM invitations i LEFT JOIN users u ON u.id = i.target_user_id
      WHERE i.used_at_ts IS NULL AND i.expires_at_ts > ?
      ORDER BY i.created_at_ts DESC`,
  )
    .bind(Math.floor(Date.now() / 1000))
    .all<{
      id: string;
      kind: 'invite' | 'reset';
      role: Role;
      note: string | null;
      created_at_ts: number;
      expires_at_ts: number;
      target_name: string | null;
    }>();
  const out: AdminInvitation[] = rows.results.map((r) => ({
    id: r.id,
    kind: r.kind,
    role: r.role,
    note: r.note,
    targetUserName: r.target_name,
    createdAt: new Date(r.created_at_ts * 1000).toISOString(),
    expiresAt: new Date(r.expires_at_ts * 1000).toISOString(),
  }));
  return c.json({ invitations: out });
});

adminRoutes.delete('/invitations/:id', async (c) => {
  const res = await c.env.DB.prepare('DELETE FROM invitations WHERE id = ? AND used_at_ts IS NULL')
    .bind(c.req.param('id'))
    .run();
  if ((res.meta.changes ?? 0) === 0) throw notFound('Invitation introuvable');
  await audit(c, 'invitation_revoked', null);
  return c.json({ ok: true });
});

// --- Logs techniques -------------------------------------------------------------------------

function parseDetail(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

adminRoutes.get('/logs', async (c) => {
  const q = validate(logQuerySchema, c.req.query());
  const where: string[] = [];
  const binds: unknown[] = [];
  const add = (clause: string, value: unknown) => {
    where.push(clause);
    binds.push(value);
  };
  if (q.category) add('l.category = ?', q.category);
  if (q.level) add('l.level = ?', q.level);
  if (q.event) add('l.event = ?', q.event);
  if (q.method) add('l.method = ?', q.method);
  if (q.userId) add('l.user_id = ?', q.userId);
  if (q.from) add('l.created_at >= ?', new Date(q.from).toISOString());
  if (q.to) add('l.created_at <= ?', new Date(q.to).toISOString());
  if (q.before) add('l.id < ?', q.before);
  const rows = await c.env.DB.prepare(
    `SELECT l.*, u.display_name AS user_name FROM logs l LEFT JOIN users u ON u.id = l.user_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY l.id DESC LIMIT ?`,
  )
    .bind(...binds, q.limit)
    .all<{
      id: number;
      created_at: string;
      level: LogEntryDto['level'];
      category: LogEntryDto['category'];
      event: string;
      user_id: string | null;
      user_name: string | null;
      method: string | null;
      ip: string | null;
      detail: string | null;
    }>();
  const logs: LogEntryDto[] = rows.results.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    level: r.level,
    category: r.category,
    event: r.event,
    userId: r.user_id,
    userName: r.user_name,
    method: r.method,
    ip: r.ip,
    detail: parseDetail(r.detail),
  }));
  return c.json({ logs, nextBefore: logs.length === q.limit ? (logs.at(-1)?.id ?? null) : null });
});

adminRoutes.get('/audit', async (c) => {
  const before = Number(c.req.query('before')) || null;
  const limit = Math.min(Number(c.req.query('limit')) || 50, 200);
  const rows = await c.env.DB.prepare(
    `SELECT a.*, actor.display_name AS actor_name, target.display_name AS target_name
       FROM audit_log a
       LEFT JOIN users actor ON actor.id = a.actor_id
       LEFT JOIN users target ON target.id = a.target_user_id
      ${before ? 'WHERE a.id < ?' : ''}
      ORDER BY a.id DESC LIMIT ?`,
  )
    .bind(...(before ? [before, limit] : [limit]))
    .all<{
      id: number;
      created_at: string;
      actor_id: string | null;
      actor_name: string | null;
      action: string;
      target_user_id: string | null;
      target_name: string | null;
      detail: string | null;
      ip: string | null;
    }>();
  const entries: AuditEntryDto[] = rows.results.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    actorId: r.actor_id,
    actorName: r.actor_name,
    action: r.action,
    targetUserId: r.target_user_id,
    targetUserName: r.target_name,
    detail: parseDetail(r.detail),
    ip: r.ip,
  }));
  return c.json({
    entries,
    nextBefore: entries.length === limit ? (entries.at(-1)?.id ?? null) : null,
  });
});

/** État de santé des synchros par utilisateur (aucun contenu, seulement statut et dernière erreur). */
adminRoutes.get('/sync-status', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT s.user_id, u.display_name, s.kind, s.last_sync_at, s.last_status, s.last_error
       FROM sync_state s JOIN users u ON u.id = s.user_id
      WHERE s.last_error IS NULL OR s.last_error != 'not_enabled'
      ORDER BY (s.last_status = 'error') DESC, s.last_sync_at DESC`,
  ).all<{
    user_id: string;
    display_name: string;
    kind: 'ecoledirecte' | 'gmail';
    last_sync_at: string | null;
    last_status: 'ok' | 'error' | null;
    last_error: string | null;
  }>();
  const out: SyncStatusDto[] = rows.results.map((r) => ({
    userId: r.user_id,
    userName: r.display_name,
    kind: r.kind,
    lastSyncAt: r.last_sync_at,
    lastStatus: r.last_status,
    lastError: r.last_error,
  }));
  return c.json({ sync: out });
});

// --- Annonces --------------------------------------------------------------------------------

/** Date d'expiration normalisée en UTC ; refusée si elle est déjà passée. */
function expiryIso(value: string | null, now: string): string | null {
  if (value === null) return null;
  const iso = new Date(value).toISOString();
  if (iso <= now) throw badRequest('La date d’expiration est déjà passée', 'expires_in_past');
  return iso;
}

async function findAnnouncement(c: Ctx): Promise<AnnouncementRow> {
  const row = await c.env.DB.prepare('SELECT * FROM announcements WHERE id = ?')
    .bind(c.req.param('id') ?? '')
    .first<AnnouncementRow>();
  if (!row) throw notFound('Annonce introuvable');
  return row;
}

adminRoutes.get('/announcements', async (c) => {
  const q = validate(announcementQuerySchema, c.req.query());
  const now = nowIso();
  const rows = await c.env.DB.prepare(
    `SELECT a.*, u.display_name AS created_by_name,
            (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id = a.id) AS read_count
       FROM announcements a LEFT JOIN users u ON u.id = a.created_by
      ${q.level ? 'WHERE a.level = ?' : ''}`,
  )
    .bind(...(q.level ? [q.level] : []))
    .all<AnnouncementRow & { created_by_name: string | null; read_count: number }>();
  const announcements: AdminAnnouncementDto[] = rows.results
    .map((r) => ({
      ...toAnnouncementDto(r),
      active: r.active === 1,
      status: announcementStatus(r, now),
      createdByName: r.created_by_name,
      readCount: r.read_count,
    }))
    .filter((a) => !q.status || a.status === q.status)
    .sort(compareAdminAnnouncements);
  const users = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE active = 1').first<{
    n: number;
  }>();
  return c.json({
    announcements,
    userCount: users?.n ?? 0,
  } satisfies AdminAnnouncementsResponse);
});

adminRoutes.post('/announcements', async (c) => {
  const input = await parseJson(c, announcementCreateSchema);
  const now = nowIso();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO announcements (id, title, message, level, created_by, created_at, updated_at, expires_at, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      input.title,
      input.message,
      input.level,
      auth(c).userId,
      now,
      now,
      expiryIso(input.expiresAt, now),
      input.active ? 1 : 0,
    )
    .run();
  await audit(c, 'announcement_created', null, { id, level: input.level });
  return c.json({ id }, 201);
});

adminRoutes.patch('/announcements/:id', async (c) => {
  const row = await findAnnouncement(c);
  const input = await parseJson(c, announcementUpdateSchema);
  const now = nowIso();
  const next = {
    title: input.title ?? row.title,
    message: input.message ?? row.message,
    level: input.level ?? row.level,
    expires_at: input.expiresAt === undefined ? row.expires_at : expiryIso(input.expiresAt, now),
    active: input.active === undefined ? row.active : input.active ? 1 : 0,
  };
  await c.env.DB.prepare(
    `UPDATE announcements SET title = ?, message = ?, level = ?, expires_at = ?, active = ?, updated_at = ?
      WHERE id = ?`,
  )
    .bind(next.title, next.message, next.level, next.expires_at, next.active, now, row.id)
    .run();
  const onlyActive = Object.keys(input).length === 1 && input.active !== undefined;
  const action = onlyActive
    ? next.active
      ? 'announcement_activated'
      : 'announcement_deactivated'
    : 'announcement_updated';
  await audit(c, action, null, {
    id: row.id,
    level: next.level,
    ...(next.level !== row.level ? { previousLevel: row.level } : {}),
  });
  return c.json({ ok: true });
});

/** Suppression définitive ; les lectures partent par ON DELETE CASCADE. */
adminRoutes.delete('/announcements/:id', async (c) => {
  const row = await findAnnouncement(c);
  await c.env.DB.prepare('DELETE FROM announcements WHERE id = ?').bind(row.id).run();
  await audit(c, 'announcement_deleted', null, { id: row.id, level: row.level });
  return c.json({ ok: true });
});
