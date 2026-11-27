import { Hono } from 'hono';
import {
  changePasswordSchema,
  profileSchema,
  totpDisableSchema,
  totpEnableSchema,
  type AccountInfo,
  type IdentityInfo,
} from '@panel/shared';
import { getUser, listIdentities } from '../db/users';
import { verifyPassword } from '../lib/crypto';
import { badRequest, notFound, nowIso, parseJson, unauthorized } from '../lib/http';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { enforceRateLimit, POLICIES } from '../lib/ratelimit';
import { revokeUserSessions } from '../lib/sessions';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../lib/totp';
import { getPasswordIdentity, savePasswordData, setPassword } from '../services/accounts';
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
  const body: AccountInfo = {
    user: { id: user.id, displayName: user.display_name, role: user.role },
    identities,
    totpEnabled: pw?.data.totp?.enabled === true,
    hasPassword: pw !== null,
  };
  return c.json(body);
});

accountRoutes.patch('/profile', async (c) => {
  const a = auth(c);
  const { displayName } = await parseJson(c, profileSchema);
  await c.env.DB.prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?')
    .bind(displayName, nowIso(), a.userId)
    .run();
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
  }
  await setPassword(c.env, a.userId, input.newPassword, input.username, { keepTotp: true });
  await revokeUserSessions(c.env.DB, a.userId, a.sessionId);
  logEvent(c, { level: 'info', category: 'auth', event: 'password_changed', userId: a.userId });
  return c.json({ ok: true });
});

// --- TOTP ----------------------------------------------------------------------------------

accountRoutes.post('/totp/setup', async (c) => {
  const a = auth(c);
  const pw = await getPasswordIdentity(c.env, a.userId);
  if (!pw) throw badRequest("Définissez d'abord un mot de passe", 'password_required');
  if (pw.data.totp?.enabled)
    throw badRequest('La double authentification est déjà active', 'totp_already_enabled');
  const secret = generateTotpSecret();
  await savePasswordData(c.env, pw.identity.id, { ...pw.data, totp: { secret, enabled: false } });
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
  const { code } = await parseJson(c, totpEnableSchema);
  const pw = await getPasswordIdentity(c.env, a.userId);
  const totp = pw?.data.totp;
  if (!pw || !totp || totp.enabled)
    throw badRequest('Aucune configuration en attente', 'no_pending_totp');
  const step = await verifyTotp(totp.secret, code);
  if (step === null) throw badRequest('Code invalide', 'invalid_totp');
  await savePasswordData(c.env, pw.identity.id, {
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
  await savePasswordData(c.env, pw.identity.id, { hash: pw.data.hash });
  logEvent(c, { level: 'info', category: 'auth', event: 'totp_disabled', userId: a.userId });
  return c.json({ ok: true });
});

accountRoutes.post('/sessions/revoke-others', async (c) => {
  const a = auth(c);
  await revokeUserSessions(c.env.DB, a.userId, a.sessionId);
  return c.json({ ok: true });
});
