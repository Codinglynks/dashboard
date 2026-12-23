import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  FEATURE_REQUIRED_SCOPES,
  GOOGLE_SCOPES,
  googleConnectSchema,
  googleFedcmSchema,
  type GoogleFedcmStart,
  type GoogleStatus,
  type LoginResult,
} from '@panel/shared';
import {
  getIdentity,
  getIdentityBySubject,
  getUser,
  identityContext,
  insertIdentityStatement,
  isUniqueViolation,
  updateIdentityData,
} from '../db/users';
import { clearCookie, readCookie, writeCookie } from '../lib/cookies';
import { encryptJson } from '../lib/crypto';
import { badRequest, conflict, clientNetwork, parseJson, unauthorized } from '../lib/http';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { enforceRateLimit, POLICIES } from '../lib/ratelimit';
import { requireRecentAuth } from '../lib/recent-auth';
import {
  buildAuthUrl,
  decodeIdToken,
  exchangeCode,
  GoogleOAuthError,
  newPkce,
  pkceChallenge,
  revokeToken,
  verifyIdToken,
} from '../integrations/google/oauth';
import {
  featuresOf,
  readGoogleData,
  saveGoogleData,
  scopesFromResponse,
  type GoogleData,
} from '../integrations/google/tokens';
import { effectiveFeatures, gmailDisabled, gmailEnabled, googleCreds } from '../lib/google-config';
import { appOrigin } from '../lib/origin';
import { consumeOAuthState, createOAuthState, OAUTH_STATE_TTL_SEC } from '../services/oauth-state';
import type { AppEnv } from '../types';
import { clearGoogleStatements } from '../services/unlink';
import { finishFirstFactor, logLoginFailure } from './auth';

const redirectUri = (c: Context<AppEnv>) => `${appOrigin(c)}/api/auth/google/callback`;

/**
 * Connexion (redirection ou FedCM). Identification par `sub` uniquement, jamais par l'e-mail ; pas
 * d'inscription automatique. Retourne null si aucun compte actif n'est rattaché.
 */
async function loginBySubject(c: Context<AppEnv>, sub: string) {
  const identity = await getIdentityBySubject(c.env.DB, 'google', sub);
  if (!identity) {
    logLoginFailure(c, 'google', 'not_whitelisted');
    return null;
  }
  const user = await getUser(c.env.DB, identity.user_id);
  if (!user || user.active !== 1) {
    logLoginFailure(c, 'google', 'inactive_account', identity.user_id);
    return null;
  }
  return finishFirstFactor(c, user.id, 'google');
}

/** Routes publiques : connexion par Google + callback OAuth unique. Montées sur /api/auth/google. */
export const googleAuthRoutes = new Hono<AppEnv>();

googleAuthRoutes.get('/login', async (c) => {
  const creds = googleCreds(c.env);
  if (!creds) return c.redirect('/login?error=google_disabled');
  await enforceRateLimit(
    c.env.DB,
    `oauth:ip:${clientNetwork(c)}`,
    POLICIES.oauthStart.limit,
    POLICIES.oauthStart.windowSec,
  );
  const pkce = newPkce();
  const { state, binding } = await createOAuthState(c.env, {
    purpose: 'login',
    userId: null,
    verifier: pkce.verifier,
    features: [],
  });
  writeCookie(c, 'oauth', binding, 600);
  return c.redirect(
    buildAuthUrl({
      clientId: creds.clientId,
      redirectUri: redirectUri(c),
      scopes: [...GOOGLE_SCOPES.login],
      state,
      codeChallenge: await pkceChallenge(pkce.verifier),
      prompt: 'select_account',
    }),
  );
});

// --- Connexion par FedCM (comptes déjà rattachés ; les autorisations restent en OAuth) ------

googleAuthRoutes.post('/fedcm/start', async (c) => {
  const creds = googleCreds(c.env);
  if (!creds) throw badRequest("La connexion Google n'est pas configurée.", 'google_disabled');
  await enforceRateLimit(
    c.env.DB,
    `oauth:ip:${clientNetwork(c)}`,
    POLICIES.oauthStart.limit,
    POLICIES.oauthStart.windowSec,
  );
  // Le `state` sert de nonce : usage unique, lié à ce navigateur par le cookie.
  const { state, binding } = await createOAuthState(c.env, {
    purpose: 'login',
    userId: null,
    verifier: '',
    features: [],
  });
  writeCookie(c, 'oauth', binding, 600);
  return c.json({ clientId: creds.clientId, nonce: state } satisfies GoogleFedcmStart);
});

googleAuthRoutes.post('/fedcm', async (c) => {
  const creds = googleCreds(c.env);
  if (!creds) throw badRequest("La connexion Google n'est pas configurée.", 'google_disabled');
  await enforceRateLimit(
    c.env.DB,
    `fedcm:ip:${clientNetwork(c)}`,
    POLICIES.loginIp.limit,
    POLICIES.loginIp.windowSec,
  );
  const { token } = await parseJson(c, googleFedcmSchema);
  const binding = readCookie(c, 'oauth');
  clearCookie(c, 'oauth');

  let claims;
  try {
    claims = await verifyIdToken(token, creds.clientId);
  } catch (err) {
    logLoginFailure(c, 'google', err instanceof GoogleOAuthError ? err.code : 'google_error');
    throw unauthorized('Erreur lors de la connexion Google, réessayez.', 'google_error');
  }
  const st = claims.nonce ? await consumeOAuthState(c.env, claims.nonce, binding) : null;
  if (st?.purpose !== 'login') {
    logLoginFailure(c, 'google', 'invalid_state');
    throw unauthorized('La connexion Google a expiré, réessayez.', 'invalid_state');
  }
  const login = await loginBySubject(c, claims.sub);
  if (!login) {
    throw unauthorized(
      "Ce compte Google n'est rattaché à aucun compte Panel. Connectez-vous autrement puis rattachez-le dans les paramètres.",
      'google_not_linked',
    );
  }
  return c.json(login satisfies LoginResult);
});

googleAuthRoutes.get('/callback', async (c) => {
  const creds = googleCreds(c.env);
  if (!creds) return c.redirect('/login?error=google_disabled');
  const binding = readCookie(c, 'oauth');
  clearCookie(c, 'oauth');
  const state = c.req.query('state');
  const st = state ? await consumeOAuthState(c.env, state, binding) : null;
  if (!st) {
    logLoginFailure(c, 'google', 'invalid_state');
    return c.redirect('/login?error=invalid_state');
  }
  const failTo = (code: string) =>
    st.purpose === 'login'
      ? `/login?error=${code}`
      : `/settings?google=error&reason=${encodeURIComponent(code)}`;

  const oauthError = c.req.query('error');
  const code = c.req.query('code');
  if (oauthError || !code) {
    if (st.purpose === 'login') logLoginFailure(c, 'google', oauthError ?? 'no_code');
    return c.redirect(failTo(oauthError === 'access_denied' ? 'access_denied' : 'google_error'));
  }

  let tokens;
  let claims;
  try {
    tokens = await exchangeCode(creds, {
      code,
      verifier: st.verifier,
      redirectUri: redirectUri(c),
    });
    if (!tokens.id_token) throw new GoogleOAuthError('no_id_token', 400);
    claims = decodeIdToken(tokens.id_token, creds.clientId);
  } catch (err) {
    const reason = err instanceof GoogleOAuthError ? err.code : 'google_error';
    if (st.purpose === 'login') logLoginFailure(c, 'google', reason);
    else
      logEvent(c, {
        level: 'warn',
        category: 'auth',
        event: 'google_connect_failed',
        userId: st.userId,
        method: 'google',
        detail: { reason },
      });
    return c.redirect(failTo('google_error'));
  }

  // --- Connexion ---------------------------------------------------------------------------
  if (st.purpose === 'login') {
    const login = await loginBySubject(c, claims.sub);
    if (!login) return c.redirect('/login?error=google_not_linked');
    // Dans le fragment : il n'est jamais envoyé au serveur, donc absent des journaux de requêtes.
    if (login.status === 'totp_required') return c.redirect(`/login#totp=${login.challengeId}`);
    return c.redirect('/');
  }

  // --- Rattachement / activation d'une fonctionnalité -------------------------------------
  const session = c.get('auth');
  if (!session || session.userId !== st.userId) {
    return c.redirect('/login?error=session_expired');
  }
  const userId = session.userId;
  const existing = await getIdentity(c.env.DB, userId, 'google');
  const bySub = await getIdentityBySubject(c.env.DB, 'google', claims.sub);
  if (bySub && bySub.user_id !== userId) return c.redirect(failTo('google_already_linked'));
  if (existing && existing.provider_subject !== claims.sub) {
    return c.redirect(failTo('google_account_mismatch'));
  }

  const previous = existing ? await readGoogleData(c.env, existing) : { scopes: [] };
  const scopes = scopesFromResponse(tokens.scope);
  const data: GoogleData = {
    refreshToken: tokens.refresh_token ?? previous.refreshToken,
    accessToken: tokens.access_token,
    accessExpiresAt: Math.floor(Date.now() / 1000) + tokens.expires_in,
    scopes: scopes.length > 0 ? scopes : previous.scopes,
    email: claims.email ?? previous.email,
    needsReauth: false,
  };
  const label = claims.email ?? existing?.label ?? null;
  if (existing) {
    await updateIdentityData(
      c.env.DB,
      existing.id,
      await encryptJson(c.env, identityContext(existing), data),
      label,
    );
  } else {
    try {
      await requireRecentAuth(c, OAUTH_STATE_TTL_SEC);
    } catch {
      return c.redirect(failTo('password_confirmation_required'));
    }
    try {
      await insertIdentityStatement(c.env.DB, {
        userId,
        provider: 'google',
        subject: claims.sub,
        label,
        dataEnc: await encryptJson(
          c.env,
          identityContext({ user_id: userId, provider: 'google' }),
          data,
        ),
      }).run();
    } catch (err) {
      if (isUniqueViolation(err)) return c.redirect(failTo('google_already_linked'));
      throw err;
    }
  }
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: existing ? 'google_scopes_updated' : 'google_linked',
    userId,
    method: 'google',
    detail: { features: featuresOf(data) },
  });

  // L'utilisateur a pu décocher un scope sur l'écran de consentement : on le signale.
  const missing = st.features.filter((f) => {
    const required = FEATURE_REQUIRED_SCOPES[f as keyof typeof FEATURE_REQUIRED_SCOPES] ?? [];
    return required.some((s) => !data.scopes.includes(s));
  });
  if (missing.length > 0) {
    return c.redirect(`/settings?google=partial&missing=${encodeURIComponent(missing.join(','))}`);
  }
  return c.redirect('/settings?google=ok');
});

/** Routes authentifiées : état, connexion incrémentale, révocation. Montées sur /api/google. */
export const googleRoutes = new Hono<AppEnv>();
googleRoutes.use('*', requireAuth);

googleRoutes.get('/status', async (c) => {
  if (!googleCreds(c.env)) {
    return c.json({
      enabled: false,
      gmailEnabled: false,
      linked: false,
      email: null,
      features: { calendar: false, gmail: false, gmail_send: false, gmail_modify: false },
      needsReauth: false,
    } satisfies GoogleStatus);
  }
  const identity = await getIdentity(c.env.DB, auth(c).userId, 'google');
  if (!identity) {
    return c.json({
      enabled: true,
      gmailEnabled: gmailEnabled(c.env),
      linked: false,
      email: null,
      features: { calendar: false, gmail: false, gmail_send: false, gmail_modify: false },
      needsReauth: false,
    } satisfies GoogleStatus);
  }
  const data = await readGoogleData(c.env, identity);
  return c.json({
    enabled: true,
    gmailEnabled: gmailEnabled(c.env),
    linked: true,
    email: identity.label,
    features: effectiveFeatures(c.env, featuresOf(data)),
    needsReauth: data.needsReauth === true || (data.scopes.length > 0 && !data.refreshToken),
  } satisfies GoogleStatus);
});

/**
 * Démarre l'autorisation Google. `feature: null` = simple rattachement de l'identité de connexion
 * (openid email profile) ; sinon autorisation incrémentale du scope de la fonctionnalité.
 */
googleRoutes.post('/connect', async (c) => {
  const creds = googleCreds(c.env);
  if (!creds) throw conflict("L'intégration Google n'est pas configurée", 'google_disabled');
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `oauth:user:${a.userId}`, 20, 600);
  const { feature } = await parseJson(c, googleConnectSchema);
  if (feature?.startsWith('gmail') && gmailDisabled(c.env)) {
    throw conflict('Gmail est désactivé sur cette instance', 'gmail_disabled');
  }
  const existing = await getIdentity(c.env.DB, a.userId, 'google');
  if (!existing) await requireRecentAuth(c);

  const pkce = newPkce();
  const { state, binding } = await createOAuthState(c.env, {
    purpose: feature ? 'connect' : 'link',
    userId: a.userId,
    verifier: pkce.verifier,
    features: feature ? [feature] : [],
  });
  writeCookie(c, 'oauth', binding, 600);
  const featureScopes: string[] =
    feature === 'calendar'
      ? [...GOOGLE_SCOPES.calendar]
      : feature === 'gmail'
        ? [...GOOGLE_SCOPES.gmail]
        : feature === 'gmail_send'
          ? [...GOOGLE_SCOPES.gmail_send]
          : feature === 'gmail_modify'
            ? [...GOOGLE_SCOPES.gmail_modify]
            : [];
  const url = buildAuthUrl({
    clientId: creds.clientId,
    redirectUri: redirectUri(c),
    scopes: [...GOOGLE_SCOPES.login, ...featureScopes],
    state,
    codeChallenge: await pkceChallenge(pkce.verifier),
    incremental: feature !== null,
    offline: feature !== null,
    // prompt=consent garantit le renvoi d'un refresh token lors de l'ajout d'un scope.
    prompt: feature !== null ? 'consent' : 'select_account',
    loginHint: existing?.label ?? undefined,
  });
  return c.json({ url });
});

/** Révoque l'accès aux API Google (Calendar/Gmail) ; l'identité de connexion est conservée. */
googleRoutes.post('/revoke', async (c) => {
  const a = auth(c);
  const identity = await getIdentity(c.env.DB, a.userId, 'google');
  if (identity) {
    const data = await readGoogleData(c.env, identity);
    const token = data.refreshToken ?? data.accessToken;
    if (token) await revokeToken(token);
    await saveGoogleData(c.env, identity, { scopes: [], email: data.email });
    await c.env.DB.batch(clearGoogleStatements(c.env.DB, a.userId));
    logEvent(c, {
      level: 'info',
      category: 'auth',
      event: 'google_revoked',
      userId: a.userId,
      method: 'google',
    });
  }
  return c.json({ ok: true });
});
