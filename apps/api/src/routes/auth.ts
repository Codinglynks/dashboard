import { Hono } from 'hono';
import { z } from 'zod';
import {
  bootstrapSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  totpLoginSchema,
  type AppChallenge,
  type InvitationInfo,
  type LoginResult,
  type SessionInfo,
} from '@panel/shared';
import { getIdentity, identityContext, listIdentities, replaceIdentityData } from '../db/users';
import { encryptJson } from '../lib/crypto';
import {
  badRequest,
  clientNetwork,
  conflict,
  notFound,
  nowSec,
  parseJson,
  unauthorized,
} from '../lib/http';
import { edServerReachable } from '../integrations/ecoledirecte';
import { pronoteEnabled } from '../services/pronote';
import { googleEnabled } from '../lib/google-config';
import { logEvent } from '../lib/logger';
import { auth, ensureCsrfToken, requireAuth } from '../lib/middleware';
import { assertPasswordAllowed } from '../lib/password-policy';
import {
  enforceLoginLimits,
  enforceRateLimit,
  POLICIES,
  resetLoginLimits,
  resetRateLimit,
} from '../lib/ratelimit';
import {
  createSession,
  destroySession,
  extendRecentAuth,
  revokeUserSessions,
} from '../lib/sessions';
import { verifyTotp } from '../lib/totp';
import {
  authenticatePassword,
  createPasswordAccount,
  getPasswordIdentity,
  loginNeedsTotp,
  setPassword,
  type LoginMethod,
  type PasswordData,
} from '../services/accounts';
import { claimBootstrap, ensureBootstrapCode } from '../services/bootstrap';
import { claimTotpAttempt, createChallenge, deleteChallenge } from '../services/challenges';
import {
  claimInvitation,
  findValidInvitation,
  markInvitationUsedBy,
  releaseInvitation,
  revokeResetLinks,
} from '../services/invitations';
import {
  createAppChallenge,
  requireOfficialClient,
  turnstileSiteKey,
} from '../services/official-client';
import { unlinkIdentity } from '../services/unlink';
import { consumeWebHandoff, createWebHandoff } from '../services/web-handoff';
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
    // Turnstile sur les pages de connexion : null s'il n'est pas configuré.
    turnstileSiteKey: turnstileSiteKey(c.env),
  }),
);

authRoutes.get('/csrf', (c) => c.json({ csrfToken: ensureCsrfToken(c) }));

/** Application Android : défi à attester juste avant une connexion ou une création de compte. */
authRoutes.post('/app-challenge', async (c) =>
  c.json({ challenge: await createAppChallenge(c) } satisfies AppChallenge),
);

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
          goalMaxGrade: a.goalMaxGrade,
          avatarVersion: a.avatarVersion,
          lastLoginAt: new Date(a.lastLoginTs * 1000).toISOString(),
          privacyAccepted: a.privacyAccepted,
          totpSetupRequired: a.totpSetupRequired,
          adminUnlockSeconds: Math.max(0, (a.adminUnlockedUntil ?? 0) - nowSec()),
          adminUnlockedByDevice: a.adminUnlockedByDevice,
          hasTrustedDevice: a.hasTrustedDevice,
        },
      }
    : { authenticated: false, csrfToken };
  return c.json(body);
});

/** Méthode de la première étape, gardée pendant la demande du code. */
interface TotpChallengeData {
  method: LoginMethod;
}

/** Finalise une connexion réussie : session + cookies + log. */
export async function finishLogin(
  c: Parameters<typeof createSession>[0],
  userId: string,
  method: LoginMethod,
): Promise<void> {
  await createSession(c, userId, method);
  logEvent(c, { level: 'info', category: 'auth', event: 'login_success', userId, method });
}

/**
 * Première étape réussie, quelle que soit la méthode : ouvre la session, ou demande le code TOTP si le
 * compte a activé la double authentification.
 */
export async function finishFirstFactor(
  c: Parameters<typeof createSession>[0],
  userId: string,
  method: LoginMethod,
): Promise<Extract<LoginResult, { status: 'ok' | 'totp_required' }>> {
  if (await loginNeedsTotp(c.env, userId)) {
    const challengeId = await createChallenge(c.env, {
      kind: 'totp',
      purpose: 'login',
      userId,
      data: { method } satisfies TotpChallengeData,
    });
    return { status: 'totp_required', challengeId };
  }
  await finishLogin(c, userId, method);
  return { status: 'ok' };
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
  const ip = clientNetwork(c);
  await enforceRateLimit(
    c.env.DB,
    `bootstrap:ip:${ip}`,
    POLICIES.bootstrap.limit,
    POLICIES.bootstrap.windowSec,
  );
  const input = await parseJson(c, bootstrapSchema);
  await assertPasswordAllowed(input.password, input.username);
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

authRoutes.post('/login', requireOfficialClient, async (c) => {
  const { username, password } = await parseJson(c, loginSchema);
  await enforceLoginLimits(c, 'login', username);

  const result = await authenticatePassword(c.env, username, password);
  if (!result) {
    logLoginFailure(c, 'password', 'bad_credentials');
    throw unauthorized('Identifiants invalides', 'invalid_credentials');
  }
  if (!result.active) {
    logLoginFailure(c, 'password', 'inactive_account', result.userId);
    throw unauthorized('Identifiants invalides', 'invalid_credentials');
  }
  const login = await finishFirstFactor(c, result.userId, 'password');
  if (login.status === 'ok') await resetLoginLimits(c, 'login', username);
  return c.json(login satisfies LoginResult);
});

authRoutes.post('/login/totp', async (c) => {
  const ip = clientNetwork(c);
  await enforceRateLimit(c.env.DB, `mfa:ip:${ip}`, POLICIES.mfa.limit, POLICIES.mfa.windowSec);
  const { challengeId, code } = await parseJson(c, totpLoginSchema);
  const challenge = await claimTotpAttempt<TotpChallengeData>(c.env, challengeId);
  if (!challenge || !challenge.userId) {
    throw unauthorized('Code invalide ou expiré', 'invalid_totp');
  }
  // Limite par compte : changer d'adresse IP ou relancer la connexion ne redonne pas d'essais.
  const userKey = `mfa:login:${challenge.userId}`;
  await enforceRateLimit(c.env.DB, userKey, POLICIES.mfa.limit, POLICIES.mfa.windowSec);
  const method = challenge.data?.method ?? 'password';
  const pw = await getPasswordIdentity(c.env, challenge.userId);
  const totp = pw?.data.totp;
  if (!pw || !totp?.enabled) throw unauthorized('Code invalide ou expiré', 'invalid_totp');

  const step = await verifyTotp(totp.secret, code, { lastStep: totp.lastStep });
  if (step === null) {
    logLoginFailure(c, method, 'bad_totp', challenge.userId);
    throw unauthorized('Code invalide ou expiré', 'invalid_totp');
  }
  // Écriture conditionnelle : le même code envoyé deux fois en même temps n'ouvre qu'une session.
  const next = await encryptJson(c.env, identityContext(pw.identity), {
    ...pw.data,
    totp: { ...totp, lastStep: step },
  } satisfies PasswordData);
  if (!(await replaceIdentityData(c.env.DB, pw.identity.id, pw.identity.data_enc, next))) {
    throw unauthorized('Code invalide ou expiré', 'invalid_totp');
  }
  await deleteChallenge(c.env, challenge.id);
  await resetRateLimit(c.env.DB, userKey);
  if (method === 'password') {
    await resetLoginLimits(c, 'login', pw.identity.provider_subject);
  }
  await finishLogin(c, challenge.userId, method);
  return c.json({ status: 'ok' } satisfies LoginResult);
});

authRoutes.post('/logout', async (c) => {
  const a = c.get('auth');
  await destroySession(c);
  if (a) logEvent(c, { level: 'info', category: 'auth', event: 'logout', userId: a.userId });
  return c.json({ ok: true });
});

// --- De l'application Android au navigateur -------------------------------------------------

/** Google refuse sa page dans une WebView : le site s'ouvre dans le navigateur, connecté au même compte. */
authRoutes.post('/web-handoff', requireAuth, async (c) => {
  const { userId, sessionId } = auth(c);
  await enforceRateLimit(c.env.DB, `web-handoff:${userId}`, 20, 600);
  return c.json({ token: await createWebHandoff(c.env.DB, sessionId) });
});

authRoutes.post('/web-handoff/open', async (c) => {
  await enforceRateLimit(
    c.env.DB,
    `web-handoff:ip:${clientNetwork(c)}`,
    POLICIES.loginIp.limit,
    POLICIES.loginIp.windowSec,
  );
  const { token } = await parseJson(c, z.object({ token: z.string().min(1).max(200) }));
  const handoff = await consumeWebHandoff(c.env.DB, token);
  if (!handoff) {
    throw unauthorized('Ce lien a expiré : recommencez depuis l’application.', 'invalid_handoff');
  }
  const current = c.get('auth');
  // Jamais remplacé en silence : la suite se ferait sur un autre compte que celui affiché jusque-là.
  if (current && current.userId !== handoff.userId) {
    throw conflict(
      'Ce navigateur est connecté à un autre compte Panel. Déconnectez-le, puis recommencez depuis l’application.',
      'other_account',
    );
  }
  // L'ancienneté de la connexion est gardée : une action sensible peut encore demander le mot de passe.
  if (current) await extendRecentAuth(c.env.DB, current.sessionId, handoff.authenticatedAt);
  else await createSession(c, handoff.userId, 'application', handoff.authenticatedAt);
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: 'web_handoff',
    userId: handoff.userId,
  });
  return c.json({ ok: true });
});

// --- Invitations et réinitialisation -------------------------------------------------------

authRoutes.get('/invitation/:token', async (c) => {
  await enforceRateLimit(
    c.env.DB,
    `invite:ip:${clientNetwork(c)}`,
    POLICIES.register.limit * 3,
    POLICIES.register.windowSec,
  );
  const inv = await findValidInvitation(c.env, c.req.param('token'));
  if (!inv) throw notFound('Lien invalide ou expiré', 'invalid_invitation');
  const needsUsername =
    inv.kind === 'reset' && inv.target_user_id
      ? !(await getIdentity(c.env.DB, inv.target_user_id, 'password'))
      : false;
  // Réinitialisation : les autres méthodes de connexion, pour retirer celles que la personne ne reconnaît pas.
  const identities =
    inv.kind === 'reset' && inv.target_user_id
      ? (await listIdentities(c.env.DB, inv.target_user_id))
          .filter((i) => i.provider !== 'password')
          .map((i) => ({ id: i.id, provider: i.provider, label: i.label }))
      : [];
  const body: InvitationInfo = {
    kind: inv.kind,
    needsUsername,
    identities,
    expiresAt: new Date(inv.expires_at_ts * 1000).toISOString(),
  };
  return c.json(body);
});

authRoutes.post('/register', requireOfficialClient, async (c) => {
  await enforceRateLimit(
    c.env.DB,
    `register:ip:${clientNetwork(c)}`,
    POLICIES.register.limit,
    POLICIES.register.windowSec,
  );
  const input = await parseJson(c, registerSchema);
  await assertPasswordAllowed(input.password, input.username);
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

authRoutes.post('/reset-password', requireOfficialClient, async (c) => {
  await enforceRateLimit(
    c.env.DB,
    `register:ip:${clientNetwork(c)}`,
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
  await assertPasswordAllowed(input.password, hasPassword?.provider_subject ?? input.username);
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
  await revokeResetLinks(c.env, targetId);
  await revokeUserSessions(c.env.DB, targetId);
  for (const identity of await listIdentities(c.env.DB, targetId)) {
    if (identity.provider === 'password' || !input.unlink?.includes(identity.id)) continue;
    await unlinkIdentity(c.env, identity);
    logEvent(c, {
      level: 'info',
      category: 'auth',
      event: 'identity_unlinked',
      userId: targetId,
      method: identity.provider,
    });
  }
  logEvent(c, { level: 'info', category: 'auth', event: 'password_reset', userId: targetId });
  return c.json({ ok: true });
});
