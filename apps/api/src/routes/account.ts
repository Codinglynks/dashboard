import { Hono } from 'hono';
import {
  avatarSchema,
  PRIVACY_POLICY_VERSION,
  changePasswordSchema,
  preferencesSchema,
  profileSchema,
  reauthSchema,
  totpDisableSchema,
  totpEnableSchema,
  totpLoginSettingSchema,
  trustedDeviceCreateSchema,
  trustedDeviceOptionsSchema,
  type AccountInfo,
  type IdentityInfo,
  type TrustedDeviceCreated,
  type TrustedDevicesResponse,
} from '@panel/shared';
import { getUser, listIdentities, type IdentityRow } from '../db/users';
import { verifyPassword } from '../lib/crypto';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  nowIso,
  parseJson,
  unauthorized,
} from '../lib/http';
import { decodeAvatar } from '../services/avatar';
import { logEvent } from '../lib/logger';
import { auth, requireAdmin, requireAuth } from '../lib/middleware';
import { assertPasswordAllowed } from '../lib/password-policy';
import { enforceRateLimit, POLICIES } from '../lib/ratelimit';
import { requireRecentAuth } from '../lib/recent-auth';
import { createSession, lockAdmin, markReauthenticated, revokeUserSessions } from '../lib/sessions';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../lib/totp';
import {
  consumeTotp,
  getPasswordIdentity,
  savePasswordData,
  setPassword,
} from '../services/accounts';
import { revokeResetLinks } from '../services/invitations';
import {
  addTrustedDevice,
  assertRoomForDevice,
  creationOptions,
  DeviceError,
  listTrustedDevices,
  removeAllTrustedDevices,
  removeTrustedDevice,
} from '../services/trusted-devices';
import { unlinkIdentity } from '../services/unlink';
import type { AppEnv } from '../types';

export const accountRoutes = new Hono<AppEnv>();
accountRoutes.use('*', requireAuth);

accountRoutes.get('/', async (c) => {
  const a = auth(c);
  const user = await getUser(c.env.DB, a.userId);
  if (!user) throw notFound();
  const rows = await listIdentities(c.env.DB, a.userId);
  const pw = await getPasswordIdentity(c.env, a.userId);
  const identities: IdentityInfo[] = rows.map((r) => ({
    id: r.id,
    provider: r.provider,
    label: r.label,
    createdAt: r.created_at,
  }));
  const avatar = await c.env.DB.prepare('SELECT updated_at FROM user_avatars WHERE user_id = ?')
    .bind(a.userId)
    .first<{ updated_at: string }>();
  const body: AccountInfo = {
    user: { id: user.id, displayName: user.display_name, role: user.role },
    identities,
    totpEnabled: pw?.data.totp?.enabled === true,
    totpLoginRequired: pw?.data.totp?.enabled === true && !pw.data.totp.skipLogin,
    hasPassword: pw !== null,
    avatarVersion: avatar?.updated_at ?? null,
  };
  return c.json(body);
});

/** Acceptation de la politique de confidentialité en vigueur (comptes créés avant son ajout ou nouvelle version). */
accountRoutes.post('/privacy/accept', async (c) => {
  const a = auth(c);
  const now = nowIso();
  await c.env.DB.prepare(
    'UPDATE users SET privacy_accepted_at = ?, privacy_version = ?, updated_at = ? WHERE id = ?',
  )
    .bind(now, PRIVACY_POLICY_VERSION, now, a.userId)
    .run();
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: 'privacy_accepted',
    userId: a.userId,
    detail: { version: PRIVACY_POLICY_VERSION },
  });
  return c.json({ ok: true });
});

accountRoutes.patch('/profile', async (c) => {
  const a = auth(c);
  const { displayName } = await parseJson(c, profileSchema);
  await c.env.DB.prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?')
    .bind(displayName, nowIso(), a.userId)
    .run();
  return c.json({ ok: true });
});

// --- Photo de profil ----------------------------------------------------------------------------

/** Photo du compte connecté uniquement (l'élève ou le parent voit la sienne). */
accountRoutes.get('/avatar', async (c) => {
  const a = auth(c);
  const row = await c.env.DB.prepare('SELECT mime, data FROM user_avatars WHERE user_id = ?')
    .bind(a.userId)
    .first<{ mime: string; data: ArrayBuffer | number[] }>();
  if (!row) throw notFound('Aucune photo de profil');
  // D1 rend parfois un BLOB sous forme de tableau d'octets plutôt que d'ArrayBuffer : on normalise.
  const body = Array.isArray(row.data) ? Uint8Array.from(row.data) : row.data;
  return new Response(body, {
    headers: {
      'Content-Type': row.mime,
      // L'URL porte la version (`?v=…`) : le cache peut garder l'image, elle change avec la version.
      'Cache-Control': 'private, max-age=86400',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

accountRoutes.put('/avatar', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `avatar:user:${a.userId}`, 30, 3600);
  const { dataUrl } = await parseJson(c, avatarSchema);
  const avatar = decodeAvatar(dataUrl);
  const now = nowIso();
  await c.env.DB.prepare(
    `INSERT INTO user_avatars (user_id, mime, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`,
  )
    .bind(a.userId, avatar.mime, avatar.data, now)
    .run();
  return c.json({ ok: true, avatarVersion: now });
});

accountRoutes.delete('/avatar', async (c) => {
  const a = auth(c);
  await c.env.DB.prepare('DELETE FROM user_avatars WHERE user_id = ?').bind(a.userId).run();
  return c.json({ ok: true, avatarVersion: null });
});

/** Préférences propres au compte, lues avec la session (page d'accueil). */
accountRoutes.patch('/preferences', async (c) => {
  const a = auth(c);
  const preferences = await parseJson(c, preferencesSchema);
  await c.env.DB.prepare(
    `UPDATE users SET home_page = COALESCE(?, home_page), goal_max_grade = COALESCE(?, goal_max_grade),
                      updated_at = ?
      WHERE id = ?`,
  )
    .bind(preferences.homePage ?? null, preferences.goalMaxGrade ?? null, nowIso(), a.userId)
    .run();
  return c.json({ ok: true, ...preferences });
});

/** Confirme le mot de passe avant une action sensible (réponse `password_confirmation_required`). */
accountRoutes.post('/reauth', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `reauth:user:${a.userId}`, 10, 900);
  const { password } = await parseJson(c, reauthSchema);
  const pw = await getPasswordIdentity(c.env, a.userId);
  if (!pw || !(await verifyPassword(password, pw.data.hash))) {
    throw badRequest('Mot de passe incorrect', 'invalid_password');
  }
  await markReauthenticated(c.env.DB, a.sessionId);
  return c.json({ ok: true });
});

accountRoutes.post('/password', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `pwchange:user:${a.userId}`, 10, 900);
  const input = await parseJson(c, changePasswordSchema);
  const pw = await getPasswordIdentity(c.env, a.userId);
  if (pw) {
    if (!input.currentPassword || !(await verifyPassword(input.currentPassword, pw.data.hash))) {
      throw unauthorized('Mot de passe actuel incorrect', 'invalid_credentials');
    }
  } else {
    await requireRecentAuth(c);
  }
  await assertPasswordAllowed(input.newPassword, pw?.identity.provider_subject ?? input.username);
  await setPassword(c.env, a.userId, input.newPassword, input.username, { keepTotp: true });
  await revokeResetLinks(c.env, a.userId);
  // Nouvelle session pour cet appareil aussi : une copie de l'ancien cookie ne vaut plus rien.
  await revokeUserSessions(c.env.DB, a.userId);
  await createSession(c, a.userId, 'password');
  logEvent(c, { level: 'info', category: 'auth', event: 'password_changed', userId: a.userId });
  return c.json({ ok: true });
});

// --- TOTP ----------------------------------------------------------------------------------

accountRoutes.post('/totp/setup', async (c) => {
  const a = auth(c);
  await requireRecentAuth(c);
  const pw = await getPasswordIdentity(c.env, a.userId);
  if (!pw) throw badRequest("Définissez d'abord un mot de passe", 'password_required');
  if (pw.data.totp?.enabled)
    throw badRequest('La double authentification est déjà active', 'totp_already_enabled');
  const secret = generateTotpSecret();
  await savePasswordData(c.env, pw.identity, { ...pw.data, totp: { secret, enabled: false } });
  return c.json({ secret, otpauthUri: otpauthUri(secret, pw.identity.provider_subject) });
});

accountRoutes.post('/totp/enable', async (c) => {
  const a = auth(c);
  await enforceRateLimit(
    c.env.DB,
    `mfa:user:${a.userId}`,
    POLICIES.mfa.limit,
    POLICIES.mfa.windowSec,
  );
  await requireRecentAuth(c);
  const { code } = await parseJson(c, totpEnableSchema);
  const pw = await getPasswordIdentity(c.env, a.userId);
  const totp = pw?.data.totp;
  if (!pw || !totp || totp.enabled)
    throw badRequest('Aucune configuration en attente', 'no_pending_totp');
  const step = await verifyTotp(totp.secret, code);
  if (step === null) throw badRequest('Code invalide', 'invalid_totp');
  await savePasswordData(c.env, pw.identity, {
    ...pw.data,
    totp: { secret: totp.secret, enabled: true, lastStep: step },
  });
  logEvent(c, { level: 'info', category: 'auth', event: 'totp_enabled', userId: a.userId });
  return c.json({ ok: true });
});

accountRoutes.post('/totp/disable', async (c) => {
  const a = auth(c);
  await enforceRateLimit(
    c.env.DB,
    `mfa:user:${a.userId}`,
    POLICIES.mfa.limit,
    POLICIES.mfa.windowSec,
  );
  const { password, code } = await parseJson(c, totpDisableSchema);
  const pw = await getPasswordIdentity(c.env, a.userId);
  const totp = pw?.data.totp;
  if (!pw || !totp?.enabled)
    throw badRequest("La double authentification n'est pas active", 'totp_not_enabled');
  if (!(await verifyPassword(password, pw.data.hash))) {
    throw unauthorized('Mot de passe incorrect', 'invalid_credentials');
  }
  if ((await verifyTotp(totp.secret, code, { lastStep: totp.lastStep })) === null) {
    throw badRequest('Code invalide', 'invalid_totp');
  }
  await savePasswordData(c.env, pw.identity, { hash: pw.data.hash });
  await removeAllTrustedDevices(c.env.DB, a.userId);
  await lockAdmin(c.env.DB, a.userId);
  logEvent(c, { level: 'info', category: 'auth', event: 'totp_disabled', userId: a.userId });
  return c.json({ ok: true });
});

/** Comptes admin : demander ou non le code à la connexion. Le panel Admin, lui, le demande toujours. */
accountRoutes.patch('/totp/login', async (c) => {
  const a = auth(c);
  if (a.role !== 'admin') throw forbidden('Réservé aux administrateurs');
  await enforceRateLimit(
    c.env.DB,
    `mfa:user:${a.userId}`,
    POLICIES.mfa.limit,
    POLICIES.mfa.windowSec,
  );
  const { required, code } = await parseJson(c, totpLoginSettingSchema);
  if (required) {
    const pw = await getPasswordIdentity(c.env, a.userId);
    if (pw?.data.totp) {
      await savePasswordData(c.env, pw.identity, {
        ...pw.data,
        totp: { ...pw.data.totp, skipLogin: false },
      });
    }
  } else {
    if (!code) throw badRequest('Code à 6 chiffres requis', 'totp_code_required');
    await consumeTotp(c.env, a.userId, code, { skipLogin: true });
  }
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: required ? 'totp_login_required' : 'totp_login_skipped',
    userId: a.userId,
  });
  return c.json({ ok: true });
});

// --- Appareils de confiance du panel Admin -------------------------------------------------

accountRoutes.use('/trusted-devices/*', requireAdmin);

accountRoutes.get('/trusted-devices', async (c) =>
  c.json({
    devices: await listTrustedDevices(c.env.DB, auth(c).userId),
  } satisfies TrustedDevicesResponse),
);

/** Première étape de l'ajout : un code TOTP valide, contre un défi à signer par le nouvel appareil. */
accountRoutes.post('/trusted-devices/options', async (c) => {
  const a = auth(c);
  await enforceRateLimit(
    c.env.DB,
    `mfa:user:${a.userId}`,
    POLICIES.mfa.limit,
    POLICIES.mfa.windowSec,
  );
  const { code } = await parseJson(c, trustedDeviceOptionsSchema);
  await assertRoomForDevice(c.env.DB, a.userId);
  await consumeTotp(c.env, a.userId, code);
  return c.json(
    await creationOptions(c, {
      id: a.userId,
      displayName: a.displayName,
      sessionId: a.sessionId,
    }),
  );
});

accountRoutes.post('/trusted-devices', async (c) => {
  const a = auth(c);
  const { name, credential } = await parseJson(c, trustedDeviceCreateSchema);
  try {
    const device = await addTrustedDevice(
      c,
      { id: a.userId, sessionId: a.sessionId },
      name,
      credential,
    );
    logEvent(c, {
      level: 'info',
      category: 'auth',
      event: 'trusted_device_added',
      userId: a.userId,
      detail: { device: device.id },
    });
    return c.json({ device } satisfies TrustedDeviceCreated, 201);
  } catch (err) {
    if (err instanceof DeviceError) {
      logEvent(c, {
        level: 'warn',
        category: 'auth',
        event: 'trusted_device_refused',
        userId: a.userId,
        detail: { reason: err.reason },
      });
    }
    throw err;
  }
});

accountRoutes.delete('/trusted-devices/:id', async (c) => {
  const a = auth(c);
  await requireRecentAuth(c);
  const id = c.req.param('id');
  if (!(await removeTrustedDevice(c.env.DB, a.userId, id))) throw notFound('Appareil introuvable');
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: 'trusted_device_removed',
    userId: a.userId,
    detail: { device: id },
  });
  return c.json({ ok: true });
});

accountRoutes.post('/sessions/revoke-others', async (c) => {
  const a = auth(c);
  await revokeUserSessions(c.env.DB, a.userId, a.sessionId);
  return c.json({ ok: true });
});

/** Détache une méthode de connexion (jamais la dernière). */
accountRoutes.delete('/identities/:id', async (c) => {
  const a = auth(c);
  const identity = await c.env.DB.prepare('SELECT * FROM identities WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), a.userId)
    .first<IdentityRow>();
  if (!identity) throw notFound('Méthode de connexion introuvable');
  // Sans cela, une session volée pourrait effacer le TOTP, recréer un mot de passe et ajouter son propre code.
  if (a.role === 'admin' && identity.provider === 'password') {
    throw conflict(
      'Un compte administrateur doit garder son mot de passe : la double authentification en dépend.',
      'admin_password_required',
    );
  }
  const all = await listIdentities(c.env.DB, a.userId);
  if (all.length <= 1) {
    throw conflict('Impossible de supprimer la dernière méthode de connexion', 'last_identity');
  }
  await requireRecentAuth(c);
  // Le code dépend du mot de passe : le détacher la désactiverait sans demander de code.
  if (
    identity.provider === 'password' &&
    (await getPasswordIdentity(c.env, a.userId))?.data.totp?.enabled
  ) {
    throw conflict(
      "Désactivez d'abord la double authentification : elle dépend de ce mot de passe.",
      'totp_enabled',
    );
  }
  await unlinkIdentity(c.env, identity);
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: 'identity_unlinked',
    userId: a.userId,
    method: identity.provider,
  });
  return c.json({ ok: true });
});
