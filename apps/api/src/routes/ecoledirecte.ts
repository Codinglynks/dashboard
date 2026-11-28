import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  edLoginSchema,
  edMfaSchema,
  edStudentSchema,
  edTimetableQuerySchema,
  type EdTimetableResponse,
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
  edFetchTimetable,
  edLogin,
  getEdProtocol,
  type EdAccount,
  type EdMfaAuth,
  type FaToken,
} from '../integrations/ecoledirecte';
import { encryptJson, sha256Hex } from '../lib/crypto';
import {
  badRequest,
  conflict,
  getIp,
  HttpError,
  notFound,
  parseJson,
  unauthorized,
} from '../lib/http';
import { getSettings } from '../db/settings';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { enforceRateLimit, POLICIES, resetRateLimit } from '../lib/ratelimit';
import { createChallenge, deleteChallenge, getChallenge } from '../services/challenges';
import {
  buildEdData,
  EdSyncError,
  getEdStatus,
  listGrades,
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
  auth: EdMfaAuth;
  rawPropositions: string[];
}

function mapEdError(c: Ctx, err: EdError, purpose: Purpose): HttpError {
  if (purpose === 'login')
    logLoginFailure(c, 'ecoledirecte', err.code, undefined, {
      edCode: err.edCode,
      protocol: getEdProtocol(),
    });
  else
    logEvent(c, {
      level: 'warn',
      category: 'auth',
      event: 'ed_link_failed',
      userId: c.get('auth')?.userId ?? null,
      method: 'ecoledirecte',
      detail: { reason: err.code, edCode: err.edCode, protocol: getEdProtocol() },
    });
  switch (err.code) {
    case 'bad_credentials':
      return unauthorized('Identifiants École Directe invalides', 'invalid_credentials');
    case 'mfa_failed':
      return unauthorized('Mauvaise réponse à la question de sécurité', 'mfa_failed');
    case 'relay':
      return new HttpError(
        502,
        'ecoledirecte_relay',
        'Le relais École Directe a refusé la clé : vérifiez le secret ED_RELAY_KEY du Worker panel-api (il doit égaler RELAY_KEY du VPS).',
      );
    case 'blocked':
      return new HttpError(
        502,
        'ecoledirecte_blocked',
        'École Directe a refusé la requête (HTTP 403/429) : il bloque les IP Cloudflare. Configurez le relais VPS (README, ED_API_BASE).',
      );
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
    const qcm = await edGetQcm({
      token: result.token,
      twoFa: result.twoFa,
      gtkCookie: result.gtkCookie,
    });
    const challengeId = await createChallenge(c.env, {
      kind: 'ecoledirecte',
      purpose,
      userId,
      data: {
        identifiant,
        auth: qcm.auth,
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
    const fa = await edAnswerQcm(challenge.data.auth, raw);
    // Nouvelle étape GTK avant la reconnexion avec cn/cv (comme hacf-fr/ecoledirecte_api).
    const result = await edLogin(challenge.data.identifiant, password, { fa: [fa] });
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
  c.json({ grades: await listGrades(c.env.DB, auth(c).userId, 80) }),
);

const MAX_TIMETABLE_DAYS = 14;

/** Emploi du temps École Directe sur une période (14 jours au plus). */
edRoutes.get('/timetable', async (c) => {
  const a = auth(c);
  const q = edTimetableQuerySchema.safeParse({
    start: c.req.query('start'),
    end: c.req.query('end'),
  });
  if (!q.success) throw badRequest('Période invalide', 'invalid_range');
  const span = (Date.parse(q.data.end) - Date.parse(q.data.start)) / 86400_000;
  if (!(span >= 0 && span < MAX_TIMETABLE_DAYS)) {
    throw badRequest('Période trop longue (14 jours maximum)', 'invalid_range');
  }
  const identity = await getIdentity(c.env.DB, a.userId, 'ecoledirecte');
  if (!identity) throw notFound('École Directe non rattaché');
  const data = await readEdData(c.env, identity);
  if (data.needsReauth) {
    throw new HttpError(409, 'reauth_required', 'Session École Directe expirée : reconnectez-vous');
  }
  if (!data.selectedStudentId) throw new HttpError(409, 'student_required', 'Choisissez un élève');

  const settings = await getSettings(c.env.DB, a.userId);
  try {
    const result = await edFetchTimetable(
      data.token,
      data.selectedStudentId,
      q.data.start,
      q.data.end,
      settings.timezone,
    );
    await saveEdData(c.env, identity, {
      ...data,
      token: result.token,
      tokenAt: Math.floor(Date.now() / 1000),
    });
    return c.json({ events: result.events } satisfies EdTimetableResponse);
  } catch (err) {
    if (err instanceof EdError && err.code === 'token_expired') {
      await saveEdData(c.env, identity, { ...data, needsReauth: true });
      throw new HttpError(
        409,
        'reauth_required',
        'Session École Directe expirée : reconnectez-vous',
      );
    }
    if (err instanceof EdError) {
      logEvent(c, {
        level: 'warn',
        category: 'sync',
        event: 'ed_timetable_failed',
        userId: a.userId,
        method: 'ecoledirecte',
        detail: { reason: err.code, edCode: err.edCode },
      });
      throw new HttpError(502, 'ecoledirecte_error', 'École Directe est en erreur');
    }
    throw err;
  }
});
