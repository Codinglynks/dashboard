import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  edBrowserLinkSchema,
  edBrowserLoginSchema,
  edImportSchema,
  edLoginSchema,
  edMfaSchema,
  edStudentSchema,
  type EdBrowserContext,
  type LoginResult,
} from '@panel/shared';
import {
  getIdentity,
  getIdentityBySubject,
  getUser,
  insertIdentityStatement,
  isUniqueViolation,
} from '../db/users';
import {
  EdError,
  edAnswerQcm,
  edGetQcm,
  edLogin,
  type EdAccount,
  type FaToken,
} from '../integrations/ecoledirecte';
import { encryptJson, sha256Hex } from '../lib/crypto';
import { conflict, getIp, HttpError, notFound, parseJson, unauthorized } from '../lib/http';
import { logEvent } from '../lib/logger';
import { appOrigin } from '../lib/origin';
import { auth, requireAuth } from '../lib/middleware';
import { enforceRateLimit, POLICIES, resetRateLimit } from '../lib/ratelimit';
import { createChallenge, deleteChallenge, getChallenge } from '../services/challenges';
import {
  buildEdData,
  EdSyncError,
  getEdStatus,
  listGrades,
  persistEdImport,
  readEdData,
  saveEdData,
  syncEcoleDirecte,
} from '../services/ed';
import type { AppEnv } from '../types';
import { finishLogin, logLoginFailure } from './auth';

type Purpose = 'login' | 'link';
type Ctx = Context<AppEnv>;

interface EdChallengeData {
  identifiant: string;
  token: string;
  gtkCookie: string;
  rawPropositions: string[];
}

/** Message lisible pour un refus du proxy Corsfix (statut `x-corsfix-status`). */
function proxyMessage(status: string | undefined, origin: string): string {
  switch (status) {
    case 'no_active_plan':
      return "Corsfix : aucun plan actif sur ce compte. Activez l'essai ou le plan gratuit dans https://app.corsfix.com/billing.";
    case 'invalid_api_key':
      return 'Corsfix : clé API invalide ou révoquée (secret CORSFIX_API_KEY du Worker panel-api).';
    case 'invalid_origin':
      return `Corsfix : domaine non autorisé. Enregistrez ${origin} dans votre tableau de bord Corsfix ou définissez CORSFIX_API_KEY.`;
    default:
      return `Corsfix a refusé la requête${status ? ` (${status})` : ''}. Vérifiez votre tableau de bord Corsfix.`;
  }
}

function mapEdError(c: Ctx, err: EdError, purpose: Purpose): HttpError {
  if (purpose === 'login') logLoginFailure(c, 'ecoledirecte', err.code);
  else
    logEvent(c, {
      level: 'warn',
      category: 'auth',
      event: 'ed_link_failed',
      userId: c.get('auth')?.userId ?? null,
      method: 'ecoledirecte',
      detail: { reason: err.code, edCode: err.edCode, proxy: err.detail },
    });
  switch (err.code) {
    case 'bad_credentials':
      return unauthorized('Identifiants École Directe invalides', 'invalid_credentials');
    case 'mfa_failed':
      return unauthorized('Mauvaise réponse à la question de sécurité', 'mfa_failed');
    case 'blocked':
      return new HttpError(
        502,
        'ecoledirecte_blocked',
        'École Directe a refusé la requête (HTTP 403/429) : il bloque souvent les IP Cloudflare. Voir le README (relais ED_API_BASE).',
      );
    case 'proxy':
      return new HttpError(502, 'ecoledirecte_proxy', proxyMessage(err.detail, appOrigin(c)));
    case 'unavailable':
      return new HttpError(502, 'ecoledirecte_unavailable', 'École Directe est indisponible');
    default:
      return new HttpError(502, 'ecoledirecte_error', 'Réponse inattendue d’École Directe');
  }
}

/** Fin de connexion École Directe : whitelist (login) ou rattachement (link). */
async function complete(
  c: Ctx,
  purpose: Purpose,
  userId: string | null,
  account: EdAccount,
  token: string,
  fa?: FaToken,
): Promise<Response> {
  const subject = String(account.id);
  if (purpose === 'login') {
    const identity = await getIdentityBySubject(c.env.DB, 'ecoledirecte', subject);
    if (!identity) {
      logLoginFailure(c, 'ecoledirecte', 'not_whitelisted');
      throw unauthorized(
        "Ce compte École Directe n'est rattaché à aucun compte Panel. Rattachez-le depuis « Méthodes de connexion ».",
        'ed_not_linked',
      );
    }
    const user = await getUser(c.env.DB, identity.user_id);
    if (!user || user.active !== 1) {
      logLoginFailure(c, 'ecoledirecte', 'inactive_account', identity.user_id);
      throw unauthorized('Compte non autorisé', 'ed_not_linked');
    }
    const previous = await readEdData(c.env, identity).catch(() => undefined);
    await saveEdData(c.env, identity, buildEdData(account, token, fa, previous));
    await finishLogin(c, user.id, 'ecoledirecte');
    return c.json({ status: 'ok' } satisfies LoginResult);
  }

  // Rattachement à l'utilisateur de la session.
  const a = auth(c);
  if (userId !== a.userId) throw unauthorized();
  const existing = await getIdentity(c.env.DB, a.userId, 'ecoledirecte');
  const other = await getIdentityBySubject(c.env.DB, 'ecoledirecte', subject);
  if (other && other.user_id !== a.userId) {
    throw conflict(
      'Ce compte École Directe est déjà rattaché à un autre utilisateur',
      'ed_already_linked',
    );
  }
  if (existing && existing.provider_subject !== subject) {
    throw conflict(
      'Un autre compte École Directe est déjà rattaché ; détachez-le d’abord',
      'ed_account_mismatch',
    );
  }
  if (existing) {
    const previous = await readEdData(c.env, existing).catch(() => undefined);
    await saveEdData(c.env, existing, buildEdData(account, token, fa, previous));
  } else {
    try {
      await insertIdentityStatement(c.env.DB, {
        userId: a.userId,
        provider: 'ecoledirecte',
        subject,
        label: account.displayName,
        dataEnc: await encryptJson(c.env.ENCRYPTION_KEY, buildEdData(account, token, fa)),
      }).run();
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Compte déjà rattaché', 'ed_already_linked');
      throw err;
    }
  }
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: existing ? 'ed_relinked' : 'ed_linked',
    userId: a.userId,
    method: 'ecoledirecte',
  });
  return c.json({ status: 'ok' } satisfies LoginResult);
}

async function startLogin(c: Ctx, purpose: Purpose): Promise<Response> {
  const ip = getIp(c);
  const { identifiant, password } = await parseJson(c, edLoginSchema);
  const idHash = (await sha256Hex(identifiant.toLowerCase())).slice(0, 24);
  await enforceRateLimit(
    c.env.DB,
    `login:ed:ip:${ip}`,
    POLICIES.loginIp.limit,
    POLICIES.loginIp.windowSec,
  );
  await enforceRateLimit(
    c.env.DB,
    `login:ed:id:${idHash}`,
    POLICIES.loginIdentifier.limit,
    POLICIES.loginIdentifier.windowSec,
  );
  const userId = purpose === 'link' ? auth(c).userId : null;
  let fa: FaToken | undefined;
  if (userId) {
    const existing = await getIdentity(c.env.DB, userId, 'ecoledirecte');
    if (existing) fa = (await readEdData(c.env, existing).catch(() => undefined))?.fa;
  }

  try {
    const result = await edLogin(identifiant, password, { fa: fa ? [fa] : [] });
    if (result.kind === 'ok') {
      await resetRateLimit(c.env.DB, `login:ed:id:${idHash}`);
      return await complete(c, purpose, userId, result.account, result.token, fa);
    }
    const qcm = await edGetQcm(result.token, result.gtkCookie);
    const challengeId = await createChallenge(c.env, {
      kind: 'ecoledirecte',
      purpose,
      userId,
      data: {
        identifiant,
        token: qcm.token,
        gtkCookie: result.gtkCookie,
        rawPropositions: qcm.rawPropositions,
      } satisfies EdChallengeData,
    });
    return c.json({
      status: 'ecoledirecte_mfa',
      challengeId,
      question: qcm.question,
      propositions: qcm.propositions,
    } satisfies LoginResult);
  } catch (err) {
    if (err instanceof EdError) throw mapEdError(c, err, purpose);
    throw err;
  }
}

async function answerMfa(c: Ctx, purpose: Purpose): Promise<Response> {
  const ip = getIp(c);
  await enforceRateLimit(c.env.DB, `mfa:ed:ip:${ip}`, POLICIES.mfa.limit, POLICIES.mfa.windowSec);
  const { challengeId, choice, password } = await parseJson(c, edMfaSchema);
  const challenge = await getChallenge<EdChallengeData>(c.env, challengeId, 'ecoledirecte');
  if (!challenge || challenge.purpose !== purpose) {
    throw unauthorized('Étape expirée, recommencez la connexion', 'challenge_expired');
  }
  if (purpose === 'link' && challenge.userId !== auth(c).userId) {
    throw unauthorized('Étape expirée, recommencez la connexion', 'challenge_expired');
  }
  const raw = challenge.data.rawPropositions[choice];
  if (raw === undefined) throw unauthorized('Choix invalide', 'mfa_failed');

  // Une seule tentative par QCM : une mauvaise réponse peut verrouiller le compte École Directe.
  await deleteChallenge(c.env, challenge.id);
  try {
    const fa = await edAnswerQcm(challenge.data.token, challenge.data.gtkCookie, raw);
    const result = await edLogin(challenge.data.identifiant, password, {
      fa: [fa],
      gtkCookie: challenge.data.gtkCookie,
    });
    if (result.kind !== 'ok') throw new EdError('mfa_failed');
    return await complete(c, purpose, challenge.userId, result.account, result.token, fa);
  } catch (err) {
    if (err instanceof EdError) throw mapEdError(c, err, purpose);
    throw err;
  }
}

/** Connexion publique par École Directe. Montée sur /api/auth/ecoledirecte. */
export const edAuthRoutes = new Hono<AppEnv>();
edAuthRoutes.post('/login', (c) => startLogin(c, 'login'));
edAuthRoutes.post('/mfa', (c) => answerMfa(c, 'login'));

/** Gestion du compte École Directe lié. Montée sur /api/ecoledirecte. */
export const edRoutes = new Hono<AppEnv>();
edRoutes.use('*', requireAuth);
edRoutes.post('/link', (c) => startLogin(c, 'link'));
edRoutes.post('/link/mfa', (c) => answerMfa(c, 'link'));

edRoutes.get('/status', async (c) => c.json(await getEdStatus(c.env, auth(c).userId)));

edRoutes.put('/student', async (c) => {
  const a = auth(c);
  const { studentId } = await parseJson(c, edStudentSchema);
  const identity = await getIdentity(c.env.DB, a.userId, 'ecoledirecte');
  if (!identity) throw notFound('École Directe non rattaché');
  const data = await readEdData(c.env, identity);
  if (!data.students.some((s) => s.id === studentId)) throw notFound('Élève introuvable');
  await saveEdData(c.env, identity, { ...data, selectedStudentId: studentId });
  return c.json({ ok: true });
});

edRoutes.post('/sync', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `sync:ed:${a.userId}`, 10, 600);
  try {
    return c.json({ ok: true, ...(await syncEcoleDirecte(c.env, a.userId)) });
  } catch (err) {
    if (err instanceof EdSyncError) {
      const messages: Record<string, string> = {
        not_linked: 'École Directe non rattaché',
        reauth_required: 'Session École Directe expirée : reconnectez-vous',
        student_required: 'Choisissez un élève',
        browser_sync_required:
          'Ce compte est synchronisé depuis votre navigateur (extension anti-CORS) : utilisez « Synchroniser » dans Réglages.',
        ed_error: 'École Directe est en erreur',
      };
      throw new HttpError(
        err.code === 'ed_error' ? 502 : 409,
        err.code,
        messages[err.code] ?? 'Erreur',
      );
    }
    throw err;
  }
});

edRoutes.get('/grades', async (c) =>
  c.json({ grades: await listGrades(c.env.DB, auth(c).userId) }),
);

// --- Mode navigateur ---------------------------------------------------------------------------
//
// École Directe bloque les IP Cloudflare : les appels partent alors du navigateur de l'utilisateur
// (avec une extension anti-CORS pour api.ecoledirecte.com) et ne font que transmettre ici le résultat.
// Le serveur ne peut PAS vérifier ces données : une identité « browser » sert uniquement à
// importer les devoirs/notes de son propriétaire, jamais à se connecter (sujet `browser:<userId>`).

edRoutes.get('/browser-context', async (c) => {
  const a = auth(c);
  const identity = await getIdentity(c.env.DB, a.userId, 'ecoledirecte');
  if (!identity) {
    return c.json({
      linked: false,
      mode: null,
      displayName: null,
      students: [],
      selectedStudentId: null,
      fa: null,
    } satisfies EdBrowserContext);
  }
  const data = await readEdData(c.env, identity);
  const browser = data.mode === 'browser';
  return c.json({
    linked: true,
    mode: browser ? 'browser' : 'server',
    displayName: data.displayName,
    students: data.students,
    selectedStudentId: data.selectedStudentId,
    fa: browser ? (data.fa ?? null) : null,
  } satisfies EdBrowserContext);
});

edRoutes.post('/link-browser', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `link:ed-browser:${a.userId}`, 20, 600);
  const { account, fa } = await parseJson(c, edBrowserLinkSchema);
  const existing = await getIdentity(c.env.DB, a.userId, 'ecoledirecte');
  const previous = existing ? await readEdData(c.env, existing).catch(() => undefined) : undefined;
  if (existing && previous?.mode !== 'browser') {
    throw conflict(
      'Un compte École Directe est déjà rattaché en mode serveur ; détachez-le d’abord',
      'ed_account_mismatch',
    );
  }
  if (previous && previous.accountId !== account.id) {
    throw conflict(
      'Un autre compte École Directe est déjà rattaché ; détachez-le d’abord',
      'ed_account_mismatch',
    );
  }
  const data = {
    ...buildEdData({ ...account, identifiant: '' }, '', fa, previous),
    mode: 'browser' as const,
    token: '',
  };
  if (existing) await saveEdData(c.env, existing, data);
  else {
    const taken = await getIdentityBySubject(c.env.DB, 'ecoledirecte', `ed:${account.id}`);
    if (taken) {
      throw conflict(
        'Ce compte École Directe est déjà rattaché à un autre utilisateur',
        'ed_already_linked',
      );
    }
    await insertIdentityStatement(c.env.DB, {
      userId: a.userId,
      provider: 'ecoledirecte',
      subject: `ed:${account.id}`,
      label: account.displayName,
      dataEnc: await encryptJson(c.env.ENCRYPTION_KEY, data),
    }).run();
  }
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: existing ? 'ed_relinked' : 'ed_linked',
    userId: a.userId,
    method: 'ecoledirecte',
    detail: { mode: 'browser' },
  });
  return c.json({ ok: true, selectedStudentId: data.selectedStudentId });
});

/** Import des devoirs/notes récupérés par le navigateur. Uniquement pour son propre compte. */
edRoutes.post('/import', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `sync:ed:${a.userId}`, 30, 600);
  const input = await parseJson(c, edImportSchema);
  const identity = await getIdentity(c.env.DB, a.userId, 'ecoledirecte');
  if (!identity) throw notFound('École Directe non rattaché');
  const data = await readEdData(c.env, identity);
  if (data.mode !== 'browser') {
    throw conflict('Ce compte est synchronisé par le serveur', 'not_browser_mode');
  }
  if (data.selectedStudentId !== input.studentId) {
    throw conflict('Élève différent de celui sélectionné', 'student_mismatch');
  }
  const result = await persistEdImport(
    c.env,
    a.userId,
    input.studentId,
    input.homework,
    input.grades,
  );
  return c.json({ ok: true, ...result });
});

/**
 * Connexion par École Directe « de confiance navigateur » (option ED_TRUST_BROWSER_LOGIN).
 * Le serveur n'a aucun moyen de vérifier le compte annoncé : n'importe qui connaissant l'id de compte
 * École Directe d'un utilisateur rattaché peut s'en servir. Garde-fous : option explicite, comptes admin exclus
 * par défaut, rate limiting, journalisation de chaque connexion.
 */
export const edBrowserLoginRoutes = new Hono<AppEnv>();
edBrowserLoginRoutes.post('/browser-login', async (c) => {
  const mode = (c.env.ED_TRUST_BROWSER_LOGIN ?? '').trim().toLowerCase();
  if (mode !== 'true' && mode !== 'all') {
    throw new HttpError(
      409,
      'browser_login_disabled',
      'La connexion École Directe depuis le navigateur est désactivée',
    );
  }
  const ip = getIp(c);
  await enforceRateLimit(
    c.env.DB,
    `login:edb:ip:${ip}`,
    POLICIES.loginIp.limit,
    POLICIES.loginIp.windowSec,
  );
  const { account } = await parseJson(c, edBrowserLoginSchema);
  await enforceRateLimit(
    c.env.DB,
    `login:edb:id:${account.id}`,
    POLICIES.loginIdentifier.limit,
    POLICIES.loginIdentifier.windowSec,
  );
  const identity = await getIdentityBySubject(c.env.DB, 'ecoledirecte', `ed:${account.id}`);
  const user = identity ? await getUser(c.env.DB, identity.user_id) : null;
  if (!identity || !user || user.active !== 1) {
    logLoginFailure(c, 'ecoledirecte', identity ? 'inactive_account' : 'not_whitelisted', user?.id);
    throw unauthorized(
      'Ce compte École Directe n’est rattaché à aucun compte Panel actif.',
      'ed_not_linked',
    );
  }
  if (user.role === 'admin' && mode !== 'all') {
    logLoginFailure(c, 'ecoledirecte', 'admin_excluded', user.id);
    throw unauthorized(
      'Connexion École Directe non autorisée pour les administrateurs : utilisez votre mot de passe.',
      'ed_admin_excluded',
    );
  }
  await resetRateLimit(c.env.DB, `login:edb:id:${account.id}`);
  await finishLogin(c, user.id, 'ecoledirecte');
  logEvent(c, {
    level: 'warn',
    category: 'auth',
    event: 'login_trusted_browser',
    userId: user.id,
    method: 'ecoledirecte',
    detail: { trust: 'browser' },
  });
  return c.json({ status: 'ok' } satisfies LoginResult);
});
