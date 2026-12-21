import { Hono } from 'hono';
import {
  bootstrapSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  totpLoginSchema,
  type InvitationInfo,
  type LoginResult,
  type SessionInfo,
} from '@panel/shared';
import { getIdentity } from '../db/users';
import { badRequest, getIp, notFound, parseJson, unauthorized } from '../lib/http';
import { edServerReachable } from '../integrations/ecoledirecte';
import { pronoteEnabled } from '../services/pronote';
import { googleEnabled } from '../lib/google-config';
import { logEvent } from '../lib/logger';
import { ensureCsrfToken } from '../lib/middleware';
import { enforceRateLimit, hitRateLimit, POLICIES, resetRateLimit } from '../lib/ratelimit';
import { createSession, destroySession, revokeUserSessions } from '../lib/sessions';
import { verifyTotp } from '../lib/totp';
import {
  authenticatePassword,
  createPasswordAccount,
  getPasswordIdentity,
  savePasswordData,
  setPassword,
} from '../services/accounts';
import { claimBootstrap, ensureBootstrapCode } from '../services/bootstrap';
import {
  createChallenge,
  deleteChallenge,
  failChallengeAttempt,
  getChallenge,
} from '../services/challenges';
import {
  claimInvitation,
  findValidInvitation,
  markInvitationUsedBy,
  releaseInvitation,
} from '../services/invitations';
import type { Bindings } from '../env';
import type { AppEnv } from '../types';

export const authRoutes = new Hono<AppEnv>();

function contactEmail(env: Bindings): string | null {
  const value = env.ADMIN_CONTACT_EMAIL?.trim() ?? '';
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value) && value.length <= 254 ? value : null;
}

/** Configuration publique : permet au frontend de masquer les intégrations non configurées. */
authRoutes.get('/config', (c) =>
  c.json({
    googleEnabled: googleEnabled(c.env),
    // Contact de l'administrateur (ADMIN_CONTACT_EMAIL) : null si absent ou invalide.
    contactEmail: contactEmail(c.env),
    // Connexion / rattachement École Directe : possible seulement via un relais (ED_API_BASE).
    edServerEnabled: edServerReachable({ apiBase: c.env.ED_API_BASE }),
    // Pronote : facultatif, proposé tant que DISABLE_PRONOTE n'est pas « true ».
    pronoteEnabled: pronoteEnabled(c.env),
  }),
);

authRoutes.get('/csrf', (c) => c.json({ csrfToken: ensureCsrfToken(c) }));

authRoutes.get('/session', (c) => {
  const csrfToken = ensureCsrfToken(c);
  const a = c.get('auth');
  const body: SessionInfo = a
    ? {
        authenticated: true,
        csrfToken,
        user: {
          id: a.userId,
          displayName: a.displayName,
          role: a.role,
          onboarding: a.onboarding,
          homePage: a.homePage,
          avatarVersion: a.avatarVersion,
          privacyAccepted: a.privacyAccepted,
        },
      }
    : { authenticated: false, csrfToken };
  return c.json(body);
});

/** Finalise une connexion réussie : session + cookies + log. */
export async function finishLogin(
  c: Parameters<typeof createSession>[0],
  userId: string,
  method: 'password' | 'google' | 'ecoledirecte',
): Promise<void> {
  await createSession(c, userId, method);
  logEvent(c, { level: 'info', category: 'auth', event: 'login_success', userId, method });
}

export function logLoginFailure(
  c: Parameters<typeof createSession>[0],
  method: string,
  reason: string,
  userId?: string | null,
  extra?: Record<string, unknown>,
): void {
  logEvent(c, {
    level: 'warn',
    category: 'auth',
    event: 'login_failed',
    method,
    userId: userId ?? null,
    detail: { reason, ...extra },
  });
}

// --- Amorçage du premier admin --------------------------------------------------------------

authRoutes.get('/bootstrap', async (c) => {
  const needsBootstrap = await ensureBootstrapCode(c.env);
  return c.json({ needsBootstrap });
});

authRoutes.post('/bootstrap', async (c) => {
  const ip = getIp(c);
  await enforceRateLimit(
    c.env.DB,
    `bootstrap:ip:${ip}`,
    POLICIES.bootstrap.limit,
    POLICIES.bootstrap.windowSec,
  );
  const input = await parseJson(c, bootstrapSchema);
  try {
    const userId = await claimBootstrap(c.env, input);
    logEvent(c, { level: 'info', category: 'admin', event: 'bootstrap_admin_created', userId });
    await finishLogin(c, userId, 'password');
    return c.json({ status: 'ok' } satisfies LoginResult, 201);
  } catch (err) {
    logLoginFailure(c, 'bootstrap', 'bootstrap_refused');
    throw err;
  }
});

// --- Login classique ------------------------------------------------------------------------

authRoutes.post('/login', async (c) => {
  const ip = getIp(c);
  const { username, password } = await parseJson(c, loginSchema);
  const db = c.env.DB;
  const ipLimit = await hitRateLimit(
    db,
    `login:ip:${ip}`,
    POLICIES.loginIp.limit,
    POLICIES.loginIp.windowSec,
  );
  const idKey = `login:id:${username}`;
  const idLimit = await hitRateLimit(
    db,
    idKey,
    POLICIES.loginIdentifier.limit,
    POLICIES.loginIdentifier.windowSec,
  );
  if (!ipLimit.allowed || !idLimit.allowed) {
    logLoginFailure(c, 'password', 'rate_limited');
    const retry = Math.max(ipLimit.retryAfter, idLimit.retryAfter);
    return c.json(
      { error: { code: 'rate_limited', message: 'Trop de tentatives. Réessayez plus tard.' } },
      429,
      { 'Retry-After': String(retry) },
    );
  }

  const result = await authenticatePassword(c.env, username, password);
  if (!result) {
    logLoginFailure(c, 'password', 'bad_credentials');
    throw unauthorized('Identifiants invalides', 'invalid_credentials');
  }
  if (!result.active) {
    logLoginFailure(c, 'password', 'inactive_account', result.userId);
    throw unauthorized('Identifiants invalides', 'invalid_credentials');
  }
  if (result.data.totp?.enabled) {
    const challengeId = await createChallenge(c.env, {
      kind: 'totp',
      purpose: 'login',
      userId: result.userId,
    });
    return c.json({ status: 'totp_required', challengeId } satisfies LoginResult);
  }
  await resetRateLimit(db, idKey);
  await finishLogin(c, result.userId, 'password');
  return c.json({ status: 'ok' } satisfies LoginResult);
});

authRoutes.post('/login/totp', async (c) => {
  const ip = getIp(c);
  await enforceRateLimit(c.env.DB, `mfa:ip:${ip}`, POLICIES.mfa.limit, POLICIES.mfa.windowSec);
  const { challengeId, code } = await parseJson(c, totpLoginSchema);
  const challenge = await getChallenge<undefined>(c.env, challengeId, 'totp');
  if (!challenge || !challenge.userId) {
    throw unauthorized('Code invalide ou expiré', 'invalid_totp');
  }
  const pw = await getPasswordIdentity(c.env, challenge.userId);
  const totp = pw?.data.totp;
  if (!pw || !totp?.enabled) throw unauthorized('Code invalide ou expiré', 'invalid_totp');

  const step = await verifyTotp(totp.secret, code, { lastStep: totp.lastStep });
  if (step === null) {
    await failChallengeAttempt(c.env, challenge.id);
    logLoginFailure(c, 'password', 'bad_totp', challenge.userId);
    throw unauthorized('Code invalide ou expiré', 'invalid_totp');
  }
  await savePasswordData(c.env, pw.identity.id, { ...pw.data, totp: { ...totp, lastStep: step } });
  await deleteChallenge(c.env, challenge.id);
  await resetRateLimit(c.env.DB, `login:id:${pw.identity.provider_subject}`);
  await finishLogin(c, challenge.userId, 'password');
  return c.json({ status: 'ok' } satisfies LoginResult);
});

authRoutes.post('/logout', async (c) => {
  const a = c.get('auth');
  await destroySession(c);
  if (a) logEvent(c, { level: 'info', category: 'auth', event: 'logout', userId: a.userId });
  return c.json({ ok: true });
});

// --- Invitations et réinitialisation -------------------------------------------------------

authRoutes.get('/invitation/:token', async (c) => {
  await enforceRateLimit(
    c.env.DB,
    `invite:ip:${getIp(c)}`,
    POLICIES.register.limit * 3,
    POLICIES.register.windowSec,
  );
  const inv = await findValidInvitation(c.env, c.req.param('token'));
  if (!inv) throw notFound('Lien invalide ou expiré', 'invalid_invitation');
  const needsUsername =
    inv.kind === 'reset' && inv.target_user_id
      ? !(await getIdentity(c.env.DB, inv.target_user_id, 'password'))
      : false;
  const body: InvitationInfo = {
    kind: inv.kind,
    needsUsername,
    expiresAt: new Date(inv.expires_at_ts * 1000).toISOString(),
  };
  return c.json(body);
});

authRoutes.post('/register', async (c) => {
  await enforceRateLimit(
    c.env.DB,
    `register:ip:${getIp(c)}`,
    POLICIES.register.limit,
    POLICIES.register.windowSec,
  );
  const input = await parseJson(c, registerSchema);
  const inv = await findValidInvitation(c.env, input.token);
  if (!inv || inv.kind !== 'invite')
    throw notFound('Lien invalide ou expiré', 'invalid_invitation');
  if (!(await claimInvitation(c.env, inv.id))) {
    throw notFound('Lien invalide ou expiré', 'invalid_invitation');
  }
  let userId: string;
  try {
    userId = await createPasswordAccount(c.env, {
      displayName: input.displayName,
      username: input.username,
      password: input.password,
      role: inv.role,
    });
  } catch (err) {
    await releaseInvitation(c.env, inv.id);
    throw err;
  }
  await markInvitationUsedBy(c.env, inv.id, userId);
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: 'account_created',
    userId,
    method: 'invitation',
  });
  await finishLogin(c, userId, 'password');
  return c.json({ status: 'ok' } satisfies LoginResult, 201);
});

authRoutes.post('/reset-password', async (c) => {
  await enforceRateLimit(
    c.env.DB,
    `register:ip:${getIp(c)}`,
    POLICIES.register.limit,
    POLICIES.register.windowSec,
  );
  const input = await parseJson(c, resetPasswordSchema);
  const inv = await findValidInvitation(c.env, input.token);
  if (!inv || inv.kind !== 'reset' || !inv.target_user_id) {
    throw notFound('Lien invalide ou expiré', 'invalid_invitation');
  }
  const targetId = inv.target_user_id;
  const hasPassword = await getIdentity(c.env.DB, targetId, 'password');
  if (!hasPassword && !input.username)
    throw badRequest("Nom d'utilisateur requis", 'username_required');
  if (!(await claimInvitation(c.env, inv.id))) {
    throw notFound('Lien invalide ou expiré', 'invalid_invitation');
  }
  try {
    await setPassword(c.env, targetId, input.password, input.username);
  } catch (err) {
    await releaseInvitation(c.env, inv.id);
    throw err;
  }
  await markInvitationUsedBy(c.env, inv.id, targetId);
  await revokeUserSessions(c.env.DB, targetId);
  logEvent(c, { level: 'info', category: 'auth', event: 'password_reset', userId: targetId });
  return c.json({ ok: true });
});
