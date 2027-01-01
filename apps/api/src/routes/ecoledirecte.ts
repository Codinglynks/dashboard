import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  currentSchoolYear,
  edCoursesQuerySchema,
  edDateParamSchema,
  edDocumentsQuerySchema,
  edFileIdSchema,
  edFileQuerySchema,
  edFileTypeSchema,
  edFolderIdSchema,
  edFolderSchema,
  edHomeworkDoneSchema,
  edMessageIdSchema,
  edMessageIdsSchema,
  edMessageMoveSchema,
  edMessageQuerySchema,
  edMessagesQuerySchema,
  edRecipientTypeSchema,
  edSendMessageSchema,
  pickEdCourses,
  pickEdDocuments,
  pickEdGrades,
  pickEdHomeworkDay,
  pickEdHomeworkList,
  pickEdMessage,
  pickEdMessages,
  pickEdSchoolLife,
  pickEdTimeline,
  pickKeys,
  derivedTaskSchema,
  edLoginSchema,
  edRegisterSchema,
  homeworkRef,
  edMfaSchema,
  edStudentSchema,
  edTimetableQuerySchema,
  toEdRecipient,
  type EdMessageRecipients,
  type EdTimetableResponse,
  type LoginResult,
} from '@panel/shared';
import {
  getIdentity,
  type IdentityRow,
  getUser,
  identityContext,
  insertIdentityStatement,
  isUniqueViolation,
} from '../db/users';
import {
  EdError,
  edAnswerQcm,
  edCreateFolder,
  edDeleteFolder,
  edDownload,
  edGetContacts,
  edGetCourses,
  edGetDocuments,
  edGetGradesRaw,
  edGetHomeworkDay,
  edGetHomeworkList,
  edGetMessage,
  edGetMessages,
  edGetQcm,
  edGetSchoolLife,
  edGetTimeline,
  edMessagesAction,
  edMessagesOwner,
  edRenameFolder,
  edSendMessage,
  edSetHomeworkDone,
  edFetchTimetable,
  edLogin,
  getEdProtocol,
  type EdAccount,
  type EdMfaAuth,
  type FaToken,
} from '../integrations/ecoledirecte';
import { encryptJson, sha256Hex } from '../lib/crypto';
import { contentDisposition } from '../lib/files';
import {
  badRequest,
  conflict,
  clientNetwork,
  HttpError,
  inBackground,
  notFound,
  parseJson,
  unauthorized,
} from '../lib/http';
import { getSettings } from '../db/settings';
import { toTask, upsertDerivedTask } from '../db/tasks';
import { zonedToUtcMs } from '../lib/time';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { requireRecentAuth } from '../lib/recent-auth';
import { enforceLoginLimits, enforceRateLimit, POLICIES, resetLoginLimits } from '../lib/ratelimit';
import { createEdAccount, ED_ALREADY_REGISTERED } from '../services/accounts';
import {
  CHALLENGE_TTL_SEC,
  createChallenge,
  deleteChallenge,
  getChallenge,
  type ChallengePurpose,
} from '../services/challenges';
import {
  claimInvitation,
  findValidInvitation,
  markInvitationUsedBy,
  releaseInvitation,
} from '../services/invitations';
import {
  buildEdData,
  edSubject,
  EdSyncError,
  findEdIdentity,
  forgetEdPassword,
  getEdStatus,
  listGrades,
  readEdData,
  reloginEd,
  markEdExpired,
  saveEdToken,
  syncEcoleDirecte,
  updateEdData,
  type EdIdentityData,
  type EdSavedCredentials,
} from '../services/ed';
import {
  clearEdCache,
  ED_CACHE_FRESH_MS,
  freshOrCopy,
  readEdCache,
  SCHOOL_API_LIMIT,
  writeEdCache,
} from '../services/ed-cache';
import { requireOfficialClient } from '../services/official-client';
import type { AppEnv } from '../types';
import { finishFirstFactor, finishLogin, logLoginFailure } from './auth';
import { gradeGoalRoutes } from './grade-goals';

type Purpose = ChallengePurpose;
type Ctx = Context<AppEnv>;

interface EdChallengeData {
  identifiant: string;
  auth: EdMfaAuth;
  rawPropositions: string[];
  /** Jeton d'invitation (création de compte), revérifié à la fin du QCM. */
  invitationToken?: string;
}

/**
 * Identifiants à conserver après une connexion réussie. Rattachement : seulement si la case « Enregistrer
 * le mot de passe » est cochée. Connexion par École Directe : le mot de passe déjà enregistré est remplacé
 * par celui qui vient de fonctionner, jamais ajouté sans accord.
 */
function credentialsToKeep(
  purpose: Purpose,
  identifiant: string,
  password: string,
  remember: boolean | undefined,
  previous: EdIdentityData | undefined,
): EdSavedCredentials | undefined {
  if (purpose === 'link') return remember ? { identifiant, password } : undefined;
  if (purpose === 'login' && previous?.credentials) return { identifiant, password };
  return undefined;
}

function mapEdError(c: Ctx, err: EdError, purpose: Purpose): HttpError {
  if (purpose !== 'link')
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
    case 'relay_down':
      return new HttpError(
        502,
        'ecoledirecte_relay_down',
        'Une erreur serveur est survenue. Elle vient de notre côté et l’administrateur du serveur est prévenu.',
      );
    case 'unavailable':
      return new HttpError(502, 'ecoledirecte_unavailable', 'École Directe est indisponible');
    default:
      return new HttpError(502, 'ecoledirecte_error', 'Réponse inattendue d’École Directe');
  }
}

async function findInvite(c: Ctx, token: string) {
  const inv = await findValidInvitation(c.env, token);
  if (!inv || inv.kind !== 'invite')
    throw notFound('Lien invalide ou expiré', 'invalid_invitation');
  return inv;
}

/** Création du compte Panel à partir du compte École Directe : son nom, son identité, sans mot de passe Panel. */
async function register(
  c: Ctx,
  invitationToken: string,
  account: EdAccount,
  token: string,
  fa?: FaToken,
): Promise<Response> {
  const subject = edSubject(account);
  if (await findEdIdentity(c.env, account)) {
    throw conflict(ED_ALREADY_REGISTERED, 'ed_already_linked');
  }
  const inv = await findInvite(c, invitationToken);
  if (!(await claimInvitation(c.env, inv.id))) {
    throw notFound('Lien invalide ou expiré', 'invalid_invitation');
  }
  let userId: string;
  try {
    userId = await createEdAccount(c.env, {
      displayName: account.displayName.trim().slice(0, 60) || 'École Directe',
      role: inv.role,
      subject,
      label: account.displayName,
      data: buildEdData(account, token, fa),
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
    method: 'ecoledirecte',
  });
  await finishLogin(c, userId, 'ecoledirecte');
  return c.json({ status: 'ok' } satisfies LoginResult, 201);
}

/** Fin de connexion École Directe : whitelist (login), rattachement (link) ou création de compte (register). */
async function complete(
  c: Ctx,
  purpose: Purpose,
  userId: string | null,
  account: EdAccount,
  token: string,
  login: { identifiant: string; password: string; remember?: boolean },
  fa?: FaToken,
  invitationToken?: string,
): Promise<Response> {
  const keep = (previous?: EdIdentityData) =>
    credentialsToKeep(purpose, login.identifiant, login.password, login.remember, previous);
  if (purpose === 'register') {
    if (!invitationToken) throw notFound('Lien invalide ou expiré', 'invalid_invitation');
    return register(c, invitationToken, account, token, fa);
  }
  if (purpose === 'login') {
    const identity = await findEdIdentity(c.env, account);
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
    await updateEdData(c.env, identity.id, (previous) =>
      buildEdData(account, token, fa, previous, keep(previous)),
    );
    return c.json((await finishFirstFactor(c, user.id, 'ecoledirecte')) satisfies LoginResult);
  }

  // Rattachement à l'utilisateur de la session.
  const a = auth(c);
  if (userId !== a.userId) throw unauthorized();
  const other = await findEdIdentity(c.env, account);
  const existing = await getIdentity(c.env.DB, a.userId, 'ecoledirecte');
  if (other && other.user_id !== a.userId) {
    throw conflict(
      'Ce compte École Directe est déjà rattaché à un autre utilisateur',
      'ed_already_linked',
    );
  }
  if (existing && existing.id !== other?.id) {
    throw conflict(
      'Un autre compte École Directe est déjà rattaché ; détachez-le d’abord',
      'ed_account_mismatch',
    );
  }
  if (existing) {
    await updateEdData(c.env, existing.id, (previous) =>
      buildEdData(account, token, fa, previous, keep(previous)),
    );
  } else {
    // Revérifié à la fin : la question de sécurité a pu prendre quelques minutes.
    await requireRecentAuth(c, CHALLENGE_TTL_SEC);
    try {
      await insertIdentityStatement(c.env.DB, {
        userId: a.userId,
        provider: 'ecoledirecte',
        subject: edSubject(account),
        label: account.displayName,
        dataEnc: await encryptJson(
          c.env,
          identityContext({ user_id: a.userId, provider: 'ecoledirecte' }),
          buildEdData(account, token, fa, undefined, keep()),
        ),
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
    detail: { passwordSaved: login.remember === true },
  });
  return c.json({ status: 'ok' } satisfies LoginResult);
}

async function startLogin(c: Ctx, purpose: Purpose): Promise<Response> {
  let invitationToken: string | undefined;
  let credentials: { identifiant: string; password: string; rememberPassword?: boolean };
  if (purpose === 'register') {
    await enforceRateLimit(
      c.env.DB,
      `register:ip:${clientNetwork(c)}`,
      POLICIES.register.limit,
      POLICIES.register.windowSec,
    );
    const input = await parseJson(c, edRegisterSchema);
    // Lien vérifié avant d'appeler École Directe ; il n'est consommé qu'une fois le compte créé.
    await findInvite(c, input.token);
    invitationToken = input.token;
    credentials = input;
  } else {
    credentials = await parseJson(c, edLoginSchema);
  }
  const { identifiant, password, rememberPassword } = credentials;
  const idHash = (await sha256Hex(identifiant.toLowerCase())).slice(0, 24);
  await enforceLoginLimits(c, 'login:ed', idHash);
  const userId = purpose === 'link' ? auth(c).userId : null;
  let fa: FaToken | undefined;
  if (userId) {
    const existing = await getIdentity(c.env.DB, userId, 'ecoledirecte');
    if (!existing) await requireRecentAuth(c);
    else fa = (await readEdData(c.env, existing).catch(() => undefined))?.fa;
  }

  try {
    const result = await edLogin(identifiant, password, { fa: fa ? [fa] : [] });
    if (result.kind === 'ok') {
      await resetLoginLimits(c, 'login:ed', idHash);
      return await complete(
        c,
        purpose,
        userId,
        result.account,
        result.token,
        { identifiant, password, remember: rememberPassword },
        fa,
        invitationToken,
      );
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
        invitationToken,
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
  await enforceRateLimit(
    c.env.DB,
    `mfa:ed:ip:${clientNetwork(c)}`,
    POLICIES.mfa.limit,
    POLICIES.mfa.windowSec,
  );
  const { challengeId, choice, password, rememberPassword } = await parseJson(c, edMfaSchema);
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
  if (!(await deleteChallenge(c.env, challenge.id))) {
    throw unauthorized('Étape expirée, recommencez la connexion', 'challenge_expired');
  }
  try {
    const fa = await edAnswerQcm(challenge.data.auth, raw);
    // Nouvelle étape GTK avant la reconnexion avec cn/cv (comme hacf-fr/ecoledirecte_api).
    const result = await edLogin(challenge.data.identifiant, password, { fa: [fa] });
    if (result.kind !== 'ok') throw new EdError('mfa_failed');
    return await complete(
      c,
      purpose,
      challenge.userId,
      result.account,
      result.token,
      { identifiant: challenge.data.identifiant, password, remember: rememberPassword },
      fa,
      challenge.data.invitationToken,
    );
  } catch (err) {
    if (err instanceof EdError) throw mapEdError(c, err, purpose);
    throw err;
  }
}

/** Connexion et création de compte publiques par École Directe. Montée sur /api/auth/ecoledirecte. */
export const edAuthRoutes = new Hono<AppEnv>();
edAuthRoutes.post('/login', requireOfficialClient, (c) => startLogin(c, 'login'));
edAuthRoutes.post('/mfa', (c) => answerMfa(c, 'login'));
edAuthRoutes.post('/register', requireOfficialClient, (c) => startLogin(c, 'register'));
edAuthRoutes.post('/register/mfa', (c) => answerMfa(c, 'register'));

/** Gestion du compte École Directe lié. Montée sur /api/ecoledirecte. */
export const edRoutes = new Hono<AppEnv>();
edRoutes.use('*', requireAuth);
edRoutes.post('/link', (c) => startLogin(c, 'link'));
edRoutes.post('/link/mfa', (c) => answerMfa(c, 'link'));

edRoutes.get('/status', async (c) => c.json(await getEdStatus(c.env, auth(c).userId)));

/** Oublie le mot de passe École Directe enregistré (la session en cours reste valable). */
edRoutes.delete('/password', async (c) => {
  const a = auth(c);
  await forgetEdPassword(c.env, a.userId);
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: 'ed_password_forgotten',
    userId: a.userId,
    method: 'ecoledirecte',
  });
  return c.json({ ok: true });
});

edRoutes.put('/student', async (c) => {
  const a = auth(c);
  const { studentId } = await parseJson(c, edStudentSchema);
  const identity = await getIdentity(c.env.DB, a.userId, 'ecoledirecte');
  if (!identity) throw notFound('École Directe non rattaché');
  const data = await readEdData(c.env, identity);
  if (!data.students.some((s) => s.id === studentId)) throw notFound('Élève introuvable');
  await updateEdData(c.env, identity.id, (current) =>
    current ? { ...current, selectedStudentId: studentId } : null,
  );
  return c.json({ ok: true });
});

edRoutes.post('/sync', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `sync:ed:${a.userId}`, 10, 600);
  try {
    const { homework, grades } = await syncEcoleDirecte(c.env, a.userId);
    return c.json({ ok: true, homework, grades });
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
  c.json({ grades: await listGrades(c.env, auth(c).userId, 80) }),
);

gradeGoalRoutes(edRoutes, 'ecoledirecte', async (c) => {
  const identity = await getIdentity(c.env.DB, auth(c).userId, 'ecoledirecte');
  if (!identity) throw notFound('École Directe non rattaché', 'ed_not_linked');
  return (await readEdData(c.env, identity)).students.map((s) => s.id);
});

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
  let data = await readEdData(c.env, identity);
  if (data.needsReauth) {
    throw new HttpError(409, 'reauth_required', 'Session École Directe expirée : reconnectez-vous');
  }
  if (!data.selectedStudentId) throw new HttpError(409, 'student_required', 'Choisissez un élève');
  const studentId = data.selectedStudentId;

  const settings = await getSettings(c.env.DB, a.userId);
  const fetchTimetable = (token: string) =>
    edFetchTimetable(token, studentId, q.data.start, q.data.end, settings.timezone);
  try {
    let result;
    try {
      result = await fetchTimetable(data.token);
    } catch (err) {
      const relogged =
        err instanceof EdError && err.code === 'token_expired'
          ? await reloginEd(c.env, identity, data)
          : null;
      if (!relogged) throw err;
      data = relogged;
      result = await fetchTimetable(data.token);
    }
    await saveEdToken(c.env, identity.id, result.token);
    return c.json({ events: result.events } satisfies EdTimetableResponse);
  } catch (err) {
    if (err instanceof EdError && err.code === 'token_expired') {
      await markEdExpired(c.env, identity.id, data.token);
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

// --- Données École Directe pour l'interface (reprise d'Ecole Directe Plus) ---------------------------
//
// Un endpoint par fonctionnalité : le navigateur n'appelle jamais École Directe et ne choisit jamais
// l'URL appelée. Le jeton reste chiffré en base ; il est renouvelé à chaque réponse. Le compte et l'élève
// sont ceux de l'identité de la session (isolation par user_id).

/** Limite par utilisateur (lecture de l'interface) et pour les téléchargements. */
const ED_API_LIMIT = SCHOOL_API_LIMIT;
const ED_DOWNLOAD_LIMIT = { limit: 60, windowSec: 600 };

interface EdSession {
  token: string;
  studentId: number;
  accountType: string;
  accountId: number;
  /** Propriétaire de la messagerie (`eleves/{id}` ou `familles/{id}`). */
  owner: string;
  userId: string;
}

function reauthRequired(): HttpError {
  return new HttpError(409, 'reauth_required', 'Session École Directe expirée : reconnectez-vous');
}

type EdRun<T> = (s: EdSession) => Promise<{ data: T; token: string }>;

interface EdContext {
  identity: IdentityRow;
  data: EdIdentityData;
  session: EdSession;
}

/** Vérifie le rattachement et applique le rate limiting ; rend le compte et l'élève de la session. */
async function edContext(c: Ctx, limit: { limit: number; windowSec: number }): Promise<EdContext> {
  const a = auth(c);
  await enforceRateLimit(
    c.env.DB,
    `ed:${limit === ED_API_LIMIT ? 'api' : 'dl'}:${a.userId}`,
    limit.limit,
    limit.windowSec,
  );
  const identity = await getIdentity(c.env.DB, a.userId, 'ecoledirecte');
  if (!identity) throw notFound('École Directe non rattaché', 'ed_not_linked');
  const data = await readEdData(c.env, identity);
  if (data.needsReauth) throw reauthRequired();
  if (!data.selectedStudentId) throw new HttpError(409, 'student_required', 'Choisissez un élève');
  const session: EdSession = {
    token: data.token,
    studentId: data.selectedStudentId,
    accountType: data.accountType,
    accountId: data.accountId,
    owner: edMessagesOwner(data.accountType, data.accountId, data.selectedStudentId),
    userId: a.userId,
  };
  return { identity, data, session };
}

/** Appelle École Directe : enregistre le jeton renouvelé et traduit les erreurs (jeton expiré → 409). */
async function callEd<T>(c: Ctx, ctx: EdContext, run: EdRun<T>): Promise<T> {
  const { identity, session } = ctx;
  let data = ctx.data;
  try {
    let result;
    try {
      result = await run(session);
    } catch (err) {
      // Mot de passe enregistré (opt-in) : reconnexion transparente, puis une seule nouvelle tentative.
      const relogged =
        err instanceof EdError && err.code === 'token_expired'
          ? await reloginEd(c.env, identity, data)
          : null;
      if (!relogged) throw err;
      data = relogged;
      result = await run({ ...session, token: data.token });
    }
    if (result.token !== data.token) await saveEdToken(c.env, identity.id, result.token);
    return result.data;
  } catch (err) {
    if (err instanceof EdError && err.code === 'token_expired') {
      await markEdExpired(c.env, identity.id, data.token);
      logEvent(c, {
        level: 'warn',
        category: 'sync',
        event: 'ed_token_expired',
        userId: session.userId,
        method: 'ecoledirecte',
      });
      throw reauthRequired();
    }
    if (err instanceof EdError) {
      logEvent(c, {
        level: 'warn',
        category: 'sync',
        event: 'ed_data_failed',
        userId: session.userId,
        method: 'ecoledirecte',
        detail: { reason: err.code, edCode: err.edCode, path: new URL(c.req.url).pathname },
      });
      if (
        err.code === 'relay' ||
        err.code === 'relay_down' ||
        err.code === 'blocked' ||
        err.code === 'unavailable'
      )
        throw mapEdError(c, err, 'link');
      throw new HttpError(502, 'ecoledirecte_error', 'École Directe est en erreur');
    }
    throw err;
  }
}

/**
 * Exécute un appel École Directe pour l'utilisateur de la session. Une modification (tout sauf GET) vide
 * le cache des lectures ; `invalidate` vide seulement les clés de ce préfixe (lecture qui change l'état).
 */
async function withEd<T>(
  c: Ctx,
  run: EdRun<T>,
  limit: { limit: number; windowSec: number } = ED_API_LIMIT,
  invalidate?: string,
): Promise<T> {
  const ctx = await edContext(c, limit);
  const result = await callEd(c, ctx, run);
  if (c.req.method !== 'GET') await clearEdCache(c.env, ctx.session.userId);
  else if (invalidate !== undefined) await clearEdCache(c.env, ctx.session.userId, invalidate);
  return result;
}

/** Lecture École Directe mise en cache (services/ed-cache.ts), par élève et par `key`. */
async function withEdCached<T>(c: Ctx, key: string, run: EdRun<T>): Promise<T> {
  const ctx = await edContext(c, ED_API_LIMIT);
  const { userId, studentId } = ctx.session;
  const cached = await readEdCache<T>(c.env, userId, studentId, key);
  if (cached && Date.now() - cached.fetchedAt < ED_CACHE_FRESH_MS) return cached.data;

  const fresh = callEd(c, ctx, run).then(async (data) => {
    // Compte détaché pendant l'appel : rien n'est enregistré.
    const linked = {
      sql: 'EXISTS (SELECT 1 FROM identities WHERE id = ?)',
      binds: [ctx.identity.id],
    };
    await inBackground(c, writeEdCache(c.env, userId, studentId, key, data, linked));
    return data;
  });
  if (!cached) return fresh;

  return freshOrCopy(cached.data, fresh, (p) => inBackground(c, p));
}

function query<T>(c: Ctx, schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }) {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) throw badRequest('Paramètres invalides', 'invalid_query');
  return parsed.data as T;
}

const yearOrCurrent = (year: string) => year || currentSchoolYear();

/** Fil d'actualité (notifications du header). */
edRoutes.get('/timeline', async (c) =>
  c.json({
    timeline: await withEdCached(c, 'timeline:', async (s) => {
      const r = await edGetTimeline(s.token, s.studentId);
      return { data: pickEdTimeline(r.data), token: r.token };
    }),
  }),
);

/** Notes en direct : périodes, notes et paramétrage (format de notes.awp, filtré). */
edRoutes.get('/notes', async (c) => {
  const { year } = query(c, edDocumentsQuerySchema);
  return c.json(
    await withEdCached(c, `notes:${year}`, async (s) => {
      const r = await edGetGradesRaw(s.token, s.studentId, year);
      return { data: pickEdGrades(r.data), token: r.token };
    }),
  );
});

/** Devoirs à venir (liste par date, format de cahierdetexte.awp). */
edRoutes.get('/homework', async (c) =>
  c.json({
    days: await withEdCached(c, 'homework:', async (s) => {
      const r = await edGetHomeworkList(s.token, s.studentId);
      return { data: pickEdHomeworkList(r.data), token: r.token };
    }),
  }),
);

/** Détail d'un jour du cahier de texte (devoirs, contenus de séance, documents). */
edRoutes.get('/homework/:date', async (c) => {
  const date = edDateParamSchema.safeParse(c.req.param('date'));
  if (!date.success) throw badRequest('Date invalide', 'invalid_date');
  return c.json(
    await withEdCached(c, `homework:${date.data}`, async (s) => {
      const r = await edGetHomeworkDay(s.token, s.studentId, date.data);
      return { data: pickEdHomeworkDay(r.data, date.data), token: r.token };
    }),
  );
});

/**
 * Tâche dérivée d'un devoir (créée à la demande, pour le planifier dans Google Calendar) : renvoie la
 * même tâche à chaque appel. Aucun appel à École Directe : seul l'élève choisi est lu.
 */
edRoutes.post('/homework/:id/task', async (c) => {
  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest('Devoir invalide', 'invalid_homework');
  const body = await parseJson(c, derivedTaskSchema);
  const a = auth(c);
  const identity = await getIdentity(c.env.DB, a.userId, 'ecoledirecte');
  if (!identity) throw notFound('École Directe non rattaché', 'ed_not_linked');
  const data = await readEdData(c.env, identity);
  if (!data.selectedStudentId) throw new HttpError(409, 'student_required', 'Choisissez un élève');
  const settings = await getSettings(c.env.DB, a.userId);
  const dueMs = zonedToUtcMs(body.date, '23:59', settings.timezone);
  const row = await upsertDerivedTask(c.env.DB, a.userId, {
    sourceRef: homeworkRef(data.selectedStudentId, id),
    title: `${body.subject} — devoir pour le ${body.date.split('-').reverse().slice(0, 2).join('/')}`,
    dueAt: new Date(dueMs).toISOString(),
    done: false,
  });
  return c.json({ task: toTask(row) });
});

/** Marque des devoirs comme faits / à faire, sur École Directe et dans les tâches dérivées. */
edRoutes.put('/homework/done', async (c) => {
  const { done, notDone } = await parseJson(c, edHomeworkDoneSchema);
  const studentId = await withEd(c, async (s) => {
    const r = await edSetHomeworkDone(s.token, s.studentId, done, notDone);
    return { data: s.studentId, token: r.token };
  });
  const userId = auth(c).userId;
  const now = new Date().toISOString();
  const statements = [
    ...done.map((id) =>
      c.env.DB.prepare(
        `UPDATE tasks SET status = 'done', completed_at = COALESCE(completed_at, ?), updated_at = ?
         WHERE user_id = ? AND source = 'ecoledirecte' AND source_ref = ?`,
      ).bind(now, now, userId, `${studentId}:${id}`),
    ),
    ...notDone.map((id) =>
      c.env.DB.prepare(
        `UPDATE tasks SET status = 'todo', completed_at = NULL, updated_at = ?
         WHERE user_id = ? AND source = 'ecoledirecte' AND source_ref = ? AND status = 'done'`,
      ).bind(now, userId, `${studentId}:${id}`),
    ),
  ];
  if (statements.length) await c.env.DB.batch(statements);
  return c.json({ ok: true });
});

/** Cours au format École Directe (emploi du temps d'EDP), 14 jours au plus. */
edRoutes.get('/timetable/courses', async (c) => {
  const q = query(c, edCoursesQuerySchema);
  const span = (Date.parse(q.end) - Date.parse(q.start)) / 86400_000;
  if (!(span >= 0 && span < MAX_TIMETABLE_DAYS)) {
    throw badRequest('Période trop longue (14 jours maximum)', 'invalid_range');
  }
  return c.json({
    courses: await withEdCached(c, `courses:${q.start}:${q.end}`, async (s) => {
      const r = await edGetCourses(s.token, s.studentId, q.start, q.end);
      return { data: pickEdCourses(r.data), token: r.token };
    }),
  });
});

/** Liste des messages d'un dossier (réception, envoyés, archivés, brouillons) et des classeurs. */
edRoutes.get('/messages', async (c) => {
  const q = query(c, edMessagesQuerySchema);
  return c.json(
    await withEdCached(c, `messages:${q.folder}:${q.classeur}:${q.year}`, async (s) => {
      const r = await edGetMessages(s.token, s.owner, q.folder, q.classeur, yearOrCurrent(q.year));
      return { data: pickEdMessages(r.data), token: r.token };
    }),
  );
});

/** Contacts par catégorie, l'un après l'autre : le jeton change à chaque réponse. */
async function readContacts(token: string) {
  const groups: EdMessageRecipients[] = [];
  for (const type of edRecipientTypeSchema.options) {
    const r = await edGetContacts(token, type);
    token = r.token;
    groups.push({ type, contacts: r.contacts });
  }
  return { groups, token };
}

/** Destinataires possibles d'un message. */
edRoutes.get('/messages/recipients', async (c) =>
  c.json({
    recipients: await withEdCached(c, 'recipients', async (s) => {
      const { groups, token } = await readContacts(s.token);
      return {
        data: groups.flatMap((g) => g.contacts.map((contact) => toEdRecipient(contact, g.type))),
        token,
      };
    }),
  }),
);

/** Envoi d'un message. Les destinataires sont relus : le navigateur n'en transmet que l'identifiant. */
edRoutes.post('/messages/send', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `ed:send:${a.userId}`, 20, 3600);
  const { recipients, ...message } = await parseJson(c, edSendMessageSchema);
  try {
    await withEd(c, async (s) => {
      // Recalculé à chaque passage : l'appel est rejoué après une reconnexion transparente.
      const wanted = new Set(recipients.map((r) => `${r.type}:${r.id}`));
      const { groups, token } = await readContacts(s.token);
      const selected = groups.map((g) => ({
        type: g.type,
        contacts: g.contacts.filter((contact) => wanted.delete(`${g.type}:${contact.id}`)),
      }));
      if (wanted.size > 0)
        throw badRequest(
          'Un destinataire n’est plus disponible : rouvrez la fenêtre pour actualiser la liste.',
          'unknown_recipient',
        );
      const r = await edSendMessage(token, s.owner, currentSchoolYear(), message, selected);
      return { data: null, token: r.token };
    });
  } catch (err) {
    if (err instanceof HttpError && err.code === 'ecoledirecte_error')
      throw new HttpError(502, 'ed_send_refused', 'École Directe a refusé l’envoi du message.');
    // Pas de réponse : le message est peut-être parti.
    if (err instanceof HttpError && err.code === 'ecoledirecte_unavailable')
      throw new HttpError(
        502,
        'ed_send_unknown',
        'École Directe n’a pas répondu : vérifiez vos messages envoyés avant de réessayer.',
      );
    throw err;
  }
  // Aucun contenu ni destinataire dans les logs.
  logEvent(c, { level: 'info', category: 'sync', event: 'ed_message_sent', userId: a.userId });
  return c.json({ ok: true }, 201);
});

/** Contenu d'un message (HTML en base64, assaini par le frontend avec DOMPurify). */
edRoutes.get('/messages/:id', async (c) => {
  const id = edMessageIdSchema.safeParse(c.req.param('id'));
  if (!id.success) throw badRequest('Message invalide', 'invalid_message');
  const q = query(c, edMessageQuerySchema);
  return c.json(
    // Ouvrir un message le marque comme lu : la liste en cache n'est plus à jour.
    await withEd(
      c,
      async (s) => {
        const r = await edGetMessage(s.token, s.owner, id.data, q.mode, yearOrCurrent(q.year));
        return { data: pickEdMessage(r.data), token: r.token };
      },
      ED_API_LIMIT,
      'messages:',
    ),
  );
});

function messageAction(name: 'marquerCommeNonLu' | 'archiver' | 'desarchiver' | 'supprimer') {
  return async (c: Ctx) => {
    const { ids } = await parseJson(c, edMessageIdsSchema);
    await withEd(c, async (s) => {
      const r = await edMessagesAction(s.token, s.owner, currentSchoolYear(), {
        action: name,
        ids,
      });
      return { data: null, token: r.token };
    });
    return c.json({ ok: true });
  };
}

edRoutes.post('/messages/unread', messageAction('marquerCommeNonLu'));
edRoutes.post('/messages/archive', messageAction('archiver'));
edRoutes.post('/messages/unarchive', messageAction('desarchiver'));
edRoutes.post('/messages/delete', messageAction('supprimer'));
edRoutes.post('/messages/move', async (c) => {
  const { ids, folderId } = await parseJson(c, edMessageMoveSchema);
  await withEd(c, async (s) => {
    const r = await edMessagesAction(s.token, s.owner, currentSchoolYear(), {
      action: 'deplacer',
      ids,
      idClasseur: folderId,
    });
    return { data: null, token: r.token };
  });
  return c.json({ ok: true });
});

/** Classeurs (dossiers) de la messagerie. */
edRoutes.post('/folders', async (c) => {
  const { name } = await parseJson(c, edFolderSchema);
  const created = await withEd(c, async (s) => {
    const r = await edCreateFolder(s.token, name);
    return { data: pickKeys(r.data, ['id', 'libelle']), token: r.token };
  });
  return c.json({ folder: created });
});

edRoutes.patch('/folders/:id', async (c) => {
  const id = edFolderIdSchema.safeParse(c.req.param('id'));
  if (!id.success) throw badRequest('Dossier invalide', 'invalid_folder');
  const { name } = await parseJson(c, edFolderSchema);
  await withEd(c, async (s) => {
    const r = await edRenameFolder(s.token, id.data, name);
    return { data: null, token: r.token };
  });
  return c.json({ ok: true });
});

edRoutes.delete('/folders/:id', async (c) => {
  const id = edFolderIdSchema.safeParse(c.req.param('id'));
  if (!id.success) throw badRequest('Dossier invalide', 'invalid_folder');
  await withEd(c, async (s) => {
    const r = await edDeleteFolder(s.token, id.data);
    return { data: null, token: r.token };
  });
  return c.json({ ok: true });
});

/** Vie scolaire : absences, retards, sanctions et encouragements. */
edRoutes.get('/schoollife', async (c) =>
  c.json(
    await withEdCached(c, 'schoollife:', async (s) => {
      const r = await edGetSchoolLife(s.token, s.studentId);
      return { data: pickEdSchoolLife(r.data), token: r.token };
    }),
  ),
);

/** Documents administratifs (bulletins, certificats…), par année scolaire. */
edRoutes.get('/documents', async (c) => {
  const { year } = query(c, edDocumentsQuerySchema);
  return c.json(
    await withEdCached(c, `documents:${year}`, async (s) => {
      const r = await edGetDocuments(s.token, s.accountType, year);
      return { data: pickEdDocuments(r.data), token: r.token };
    }),
  );
});

/** Téléchargement d'un fichier École Directe, relayé en streaming (jamais mis en mémoire). */
edRoutes.get('/files/:type/:id', async (c) => {
  const type = edFileTypeSchema.safeParse(c.req.param('type'));
  const id = edFileIdSchema.safeParse(c.req.param('id'));
  if (!type.success || !id.success) throw badRequest('Fichier invalide', 'invalid_file');
  const q = query(c, edFileQuerySchema);
  const upstream = await withEd(
    c,
    async (s) => {
      const res = await edDownload(s.token, id.data, type.data, q.idDevoir);
      return { data: res, token: res.headers.get('x-token') ?? s.token };
    },
    ED_DOWNLOAD_LIMIT,
  );
  const headers = new Headers({
    // Le fichier n'est jamais interprété par le navigateur dans notre origine.
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': contentDisposition(q.name),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'",
    'Cache-Control': 'private, no-store',
  });
  const length = upstream.headers.get('content-length');
  if (length) headers.set('Content-Length', length);
  return new Response(upstream.body, { status: 200, headers });
});
