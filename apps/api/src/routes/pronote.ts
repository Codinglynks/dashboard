/**
 * Pronote (intégration facultative). Montée sur /api/pronote.
 *
 * Mêmes endpoints de données que /api/ecoledirecte, au format École Directe : l'interface d'Ecole Directe
 * Plus (cahier de textes, notes, emploi du temps, vie scolaire, messagerie) les affiche sans distinction.
 * Le navigateur n'appelle jamais Pronote et ne choisit jamais l'URL appelée (adresse enregistrée au
 * rattachement). Le mot de passe, ou le QR code, sert une seule fois : Pronote rend un jeton de reconnexion propre à
 * l'« appareil » Panel, seul conservé (chiffré).
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  derivedTaskSchema,
  edCoursesQuerySchema,
  edDateParamSchema,
  edFileIdSchema,
  edFileQuerySchema,
  edFileTypeSchema,
  edHomeworkDoneSchema,
  edMessageIdSchema,
  edStudentSchema,
  homeworkRef,
  parsePronoteQr,
  pronoteLinkSchema,
  pronoteQrLinkSchema,
  PRONOTE_HOMEWORK_DAYS,
  type LoginResult,
} from '@panel/shared';
import { listEvaluationsDone, setEvaluationDone } from '../db/evaluations';
import { getSettings } from '../db/settings';
import { toTask, upsertDerivedTask } from '../db/tasks';
import {
  getPronoteClient,
  PronoteError,
  pronoteFetch,
  pronoteHostAllowed,
  setPronoteAllowedHosts,
  type PronoteAssignment,
  type PronoteLesson,
  type PronoteLogin,
  type PronoteSession,
} from '../integrations/pronote';
import { sha256Hex } from '../lib/crypto';
import { contentDisposition } from '../lib/files';
import {
  badRequest,
  clientNetwork,
  HttpError,
  inBackground,
  notFound,
  parseJson,
} from '../lib/http';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { enforceRateLimit, POLICIES, resetRateLimit } from '../lib/ratelimit';
import { zonedToUtcMs } from '../lib/time';
import {
  clearEdCache,
  ED_CACHE_FRESH_MS,
  freshOrCopy,
  PRONOTE_CACHE_PREFIX,
  readEdCache,
  SCHOOL_API_LIMIT,
  writeEdCache,
} from '../services/ed-cache';
import {
  deletePronote,
  getPronoteStatus,
  pronoteEnabled,
  pronoteHttpError,
  readPronoteData,
  selectPronoteStudent,
  storePronoteLogin,
  withPronote,
  type PronoteCallContext,
} from '../services/pronote';
import {
  assignmentIds,
  discussionIds,
  isEvaluationId,
  lessonContentOwner,
  lessonResourceIds,
  localDate,
  parsePronoteFileId,
  pronoteIsoDate,
  toEdCourses,
  toEdGrades,
  toEdHomeworkDay,
  toEdHomeworkList,
  toEdMessage,
  toEdMessages,
  toEdSchoolLife,
  type PronotePeriodGrades,
} from '../services/pronote-adapter';
import type { AppEnv } from '../types';
import { gradeGoalRoutes } from './grade-goals';

type Ctx = Context<AppEnv>;

/** Attente maximale des en-têtes d'une pièce jointe (le transfert lui-même n'est pas limité). */
const DOWNLOAD_HEADERS_TIMEOUT_MS = 30_000;

/** Préfixe des réponses Pronote dans le cache des lectures (table ed_cache, services/ed-cache.ts). */
const CACHE_PREFIX = PRONOTE_CACHE_PREFIX;
const API_LIMIT = SCHOOL_API_LIMIT;
const DOWNLOAD_LIMIT = { limit: 60, windowSec: 600 };
const MAX_TIMETABLE_DAYS = 14;
/** Devoirs cochés par requête : un appel Pronote chacun, dans le budget de sous-requêtes d'un Worker. */
export const MAX_PRONOTE_HOMEWORK_DONE = 20;
const DAY_MS = 86400_000;

export const pronoteRoutes = new Hono<AppEnv>();
pronoteRoutes.use('*', requireAuth);
pronoteRoutes.use('*', async (c, next) => {
  if (!pronoteEnabled(c.env))
    throw new HttpError(404, 'pronote_disabled', 'Pronote est désactivé sur cette instance');
  setPronoteAllowedHosts(c.env.PRONOTE_ALLOWED_HOSTS);
  return next();
});

// --- Rattachement ---------------------------------------------------------------------------------------

pronoteRoutes.get('/status', async (c) => c.json(await getPronoteStatus(c.env, auth(c).userId)));

/** Rattache le compte (ou s'y reconnecte) avec la connexion donnée, et journalise le résultat. */
async function link(
  c: Ctx,
  method: 'pronote' | 'pronote_qr',
  rateKey: string,
  login: (deviceUUID: string) => Promise<PronoteLogin>,
) {
  const { userId } = auth(c);
  await enforceRateLimit(
    c.env.DB,
    `login:pronote:ip:${clientNetwork(c)}`,
    POLICIES.loginIp.limit,
    POLICIES.loginIp.windowSec,
  );
  await enforceRateLimit(
    c.env.DB,
    rateKey,
    POLICIES.loginIdentifier.limit,
    POLICIES.loginIdentifier.windowSec,
  );
  // L'appareil est conservé d'une reconnexion à l'autre (Pronote le reconnaît).
  const previous = await readPronoteData(c.env, userId).catch(() => null);
  try {
    const opened = await login(previous?.credentials.deviceUUID ?? crypto.randomUUID());
    await resetRateLimit(c.env.DB, rateKey);
    const result = await storePronoteLogin(c.env, userId, opened, method === 'pronote_qr');
    await clearEdCache(c.env, userId, CACHE_PREFIX);
    logEvent(c, {
      level: 'info',
      category: 'auth',
      event: result === 'linked' ? 'pronote_linked' : 'pronote_relinked',
      userId,
      method,
    });
    return c.json({ status: 'ok' } satisfies LoginResult);
  } catch (err) {
    if (err instanceof PronoteError) {
      logEvent(c, {
        level: 'warn',
        category: 'auth',
        event: 'pronote_link_failed',
        userId,
        method,
        detail: { reason: err.code, detail: err.detail },
      });
      throw pronoteHttpError(err);
    }
    throw err;
  }
}

function checkHost(url: string) {
  if (!pronoteHostAllowed(new URL(url).hostname))
    throw pronoteHttpError(new PronoteError('host_not_allowed'));
}

/** Identifiant et mot de passe Pronote : la connexion est faite par le serveur. */
pronoteRoutes.post('/link', async (c) => {
  const input = await parseJson(c, pronoteLinkSchema);
  checkHost(input.url);
  const idHash = (await sha256Hex(`${input.url}\n${input.identifiant.toLowerCase()}`)).slice(0, 24);
  return link(c, 'pronote', `login:pronote:id:${idHash}`, (deviceUUID) =>
    getPronoteClient().loginPassword({
      url: input.url,
      kind: input.kind,
      username: input.identifiant,
      password: input.password,
      deviceUUID,
    }),
  );
});

/** QR code de l'application mobile Pronote : comptes d'ENT compris, sans mot de passe. */
pronoteRoutes.post('/link/qr', async (c) => {
  const input = await parseJson(c, pronoteQrLinkSchema);
  const qr = parsePronoteQr(input.qr);
  if (!qr)
    throw badRequest(
      'Ce QR code n’est pas celui de l’application mobile Pronote (espace élève ou parent).',
      'pronote_qr_invalid',
    );
  checkHost(qr.url);
  return link(c, 'pronote_qr', `login:pronote:qr:${auth(c).userId}`, (deviceUUID) =>
    getPronoteClient().loginQr({ ...qr, pin: input.pin, deviceUUID }),
  );
});

/** Détache Pronote : le jeton, la session et les réponses en cache sont supprimés. */
pronoteRoutes.delete('/', async (c) => {
  const a = auth(c);
  if (!(await deletePronote(c.env, a.userId))) throw notFound('Pronote non rattaché');
  await clearEdCache(c.env, a.userId, CACHE_PREFIX);
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: 'pronote_unlinked',
    userId: a.userId,
    method: 'pronote',
  });
  return c.json({ ok: true });
});

pronoteRoutes.put('/student', async (c) => {
  const a = auth(c);
  const { studentId } = await parseJson(c, edStudentSchema);
  await selectPronoteStudent(c.env, a.userId, studentId);
  return c.json({ ok: true });
});

// --- Données (format École Directe) ---------------------------------------------------------------------

type Run<T> = (session: PronoteSession, ctx: PronoteCallContext) => Promise<T>;

async function limited(c: Ctx, limit: { limit: number; windowSec: number }): Promise<string> {
  const userId = auth(c).userId;
  await enforceRateLimit(
    c.env.DB,
    `pronote:${limit === API_LIMIT ? 'api' : 'dl'}:${userId}`,
    limit.limit,
    limit.windowSec,
  );
  return userId;
}

/** Appel Pronote ; une modification vide le cache des lectures de l'utilisateur. */
async function call<T>(c: Ctx, run: Run<T>, limit = API_LIMIT): Promise<T> {
  const userId = await limited(c, limit);
  const result = await withPronote(c.env, userId, run);
  if (c.req.method !== 'GET') await clearEdCache(c.env, userId, CACHE_PREFIX);
  return result;
}

/**
 * Lecture mise en cache, comme pour École Directe (services/ed-cache.ts) : une réponse récente est servie
 * sans appeler Pronote ; si Pronote tarde ou est en panne, la copie est servie et mise à jour en fond.
 */
async function cached<T>(c: Ctx, key: string, run: Run<T>): Promise<T> {
  const userId = await limited(c, API_LIMIT);
  const data = await readPronoteData(c.env, userId).catch(() => null);
  if (!data) throw new HttpError(404, 'pronote_not_linked', 'Pronote non rattaché');
  const studentId = data.selectedStudentId ?? 0;
  const fullKey = `${CACHE_PREFIX}${key}`;
  const copy = data.needsReauth ? null : await readEdCache<T>(c.env, userId, studentId, fullKey);
  if (copy && Date.now() - copy.fetchedAt < ED_CACHE_FRESH_MS) return copy.data;

  // L'élève réellement servi (relu sous verrou) : un changement d'élève pendant l'attente ne mélange pas
  // les copies. Avec une copie, pas d'attente du verrou : si le compte est occupé, la copie est servie
  // et rien ne continue en arrière-plan à attendre le verrou.
  // La copie n'est écrite que si le même compte est toujours rattaché : une réponse tardive ne
  // repeuple pas le cache après un détachement ou un rattachement d'un autre compte.
  let served = { studentId, subject: '' };
  const fresh = withPronote(
    c.env,
    userId,
    (session, ctx) => {
      served = ctx;
      return run(session, ctx);
    },
    copy ? 0 : undefined,
  ).then(async (result) => {
    await inBackground(
      c,
      writeEdCache(c.env, userId, served.studentId, fullKey, result, {
        sql: 'EXISTS (SELECT 1 FROM pronote_accounts WHERE user_id = ? AND subject = ?)',
        binds: [userId, served.subject],
      }),
    );
    return result;
  });
  if (!copy) return fresh;

  return freshOrCopy(copy.data, fresh, (p) => inBackground(c, p));
}

function query<T>(c: Ctx, schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }) {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) throw badRequest('Paramètres invalides', 'invalid_query');
  return parsed.data as T;
}

const today = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Fenêtre de devoirs où retrouver un devoir par son identifiant numérique (cocher « Effectué »). */
const HOMEWORK_WINDOW = { before: 60, after: 120 };

async function findAssignments(
  session: PronoteSession,
  ids: number[],
): Promise<Map<number, PronoteAssignment>> {
  const start = addDays(today(), -HOMEWORK_WINDOW.before);
  const end = addDays(today(), HOMEWORK_WINDOW.after);
  const all = await getPronoteClient().assignments(session, start, end);
  const wanted = new Set(ids);
  const found = new Map<number, PronoteAssignment>();
  for (const [a, id] of assignmentIds(all)) if (wanted.has(id)) found.set(id, a);
  return found;
}

/** Pas de fil d'actualité dans Pronote : la cloche du header reste vide. */
pronoteRoutes.get('/timeline', (c) => c.json({ timeline: [] }));

/** Notes enregistrées par la synchronisation : seulement avec École Directe. */
pronoteRoutes.get('/grades', (c) => c.json({ grades: [] }));

gradeGoalRoutes(pronoteRoutes, 'pronote', async (c) => {
  const data = await readPronoteData(c.env, auth(c).userId);
  if (!data) throw new HttpError(404, 'pronote_not_linked', 'Pronote non rattaché');
  return data.students.map((s) => s.id);
});

/** Notes de chaque période de l'onglet Notes (format de notes.awp). */
pronoteRoutes.get('/notes', async (c) =>
  c.json(
    await cached(c, 'notes:', async (session) => {
      const client = getPronoteClient();
      const { periods } = client.tabPeriods(session, 'grades');
      const list: PronotePeriodGrades[] = [];
      for (const period of periods) {
        list.push({ period, overview: await client.grades(session, period) });
      }
      return toEdGrades(list);
    }),
  ),
);

/** Cours de la période, pour leurs évaluations ; `null` si l'emploi du temps ne répond pas. */
async function readEvaluations(
  c: Ctx,
  session: PronoteSession,
  start: Date,
  end: Date,
): Promise<PronoteLesson[] | null> {
  try {
    return await getPronoteClient().lessons(session, start, end);
  } catch (err) {
    // Session fermée par Pronote : `withPronote` se reconnecte et recommence.
    if (!(err instanceof PronoteError) || err.code === 'session_expired') throw err;
    logEvent(c, {
      level: 'warn',
      category: 'sync',
      event: 'pronote_evaluations_failed',
      userId: auth(c).userId,
      method: 'pronote',
      detail: { reason: err.code, detail: err.detail },
    });
    return null;
  }
}

/** Évaluations sans devoir cochées « Effectué » : lues dans Panel à chaque fois, hors du cache des lectures. */
async function evaluationsDone(c: Ctx, studentId: number): Promise<(id: unknown) => boolean> {
  const done = await listEvaluationsDone(c.env.DB, auth(c).userId);
  return (id) => done.has(homeworkRef(studentId, Number(id), 'pronote'));
}

/** Devoirs à venir (aujourd'hui et quatre semaines), groupés par date, avec les évaluations de l'emploi du temps. */
pronoteRoutes.get('/homework', async (c) => {
  const list = await cached(c, 'homework:upcoming', async (session, ctx) => {
    const start = today();
    const end = localDate(pronoteIsoDate(addDays(start, PRONOTE_HOMEWORK_DAYS)), true);
    const assignments = await getPronoteClient().assignments(session, start, end);
    const lessons = await readEvaluations(c, session, start, end);
    return {
      studentId: ctx.studentId,
      days: toEdHomeworkList(assignments, lessons ?? []),
      complete: lessons !== null,
    };
  });
  const isDone = await evaluationsDone(c, list.studentId);
  return c.json({
    days: Object.fromEntries(
      Object.entries(list.days).map(([date, items]) => [
        date,
        items.map((h) => (isDone(h.idDevoir) ? { ...h, effectue: true } : h)),
      ]),
    ),
    // `false` : des contrôles manquent peut-être, leur absence ne veut rien dire.
    complete: list.complete,
  });
});

/** Détail d'un jour : devoirs pour ce jour et contenus des séances de ce jour. */
pronoteRoutes.get('/homework/:date', async (c) => {
  const date = edDateParamSchema.safeParse(c.req.param('date'));
  if (!date.success) throw badRequest('Date invalide', 'invalid_date');
  const iso = date.data;
  const day = await cached(c, `homework:day:${iso}`, async (session, ctx) => {
    const client = getPronoteClient();
    const start = localDate(iso);
    const end = localDate(iso, true);
    const assignments = await client.assignments(session, start, end);
    // Séances du jour, et celles où les devoirs du jour ont été donnés (« Donné le »).
    const lessons = await client.lessonContents(
      session,
      new Date(start.getTime() - 21 * DAY_MS),
      end,
    );
    const timetable = await readEvaluations(c, session, start, end);
    return {
      studentId: ctx.studentId,
      ...toEdHomeworkDay(iso, assignments, lessons, timetable ?? []),
    };
  });
  const isDone = await evaluationsDone(c, day.studentId);
  return c.json({
    date: day.date,
    matieres: day.matieres.map((m) =>
      isDone(m.id) ? { ...m, aFaire: { ...(m.aFaire as object), effectue: true } } : m,
    ),
  });
});

/** Tâche dérivée d'un devoir (pour le planifier) : comme pour École Directe, sans appel à Pronote. */
pronoteRoutes.post('/homework/:id/task', async (c) => {
  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest('Devoir invalide', 'invalid_homework');
  const body = await parseJson(c, derivedTaskSchema);
  const a = auth(c);
  const studentId = await selectedStudent(c);
  const settings = await getSettings(c.env.DB, a.userId);
  const dueMs = zonedToUtcMs(body.date, '23:59', settings.timezone);
  const row = await upsertDerivedTask(c.env.DB, a.userId, {
    sourceRef: homeworkRef(studentId, id, 'pronote'),
    title: `${body.subject} — devoir pour le ${body.date.split('-').reverse().slice(0, 2).join('/')}`,
    dueAt: new Date(dueMs).toISOString(),
    done: false,
  });
  return c.json({ task: toTask(row) });
});

const NOTHING_FOUND = new Map<number, PronoteAssignment>();

/** Élève choisi, sans appel à Pronote. */
async function selectedStudent(c: Ctx): Promise<number> {
  const data = await readPronoteData(c.env, await limited(c, API_LIMIT));
  if (!data) throw new HttpError(404, 'pronote_not_linked', 'Pronote non rattaché');
  if (!data.selectedStudentId) throw new HttpError(409, 'student_required', 'Choisissez un élève');
  return data.selectedStudentId;
}

/** Marque des devoirs comme faits / à faire, sur Pronote et dans les tâches dérivées. */
pronoteRoutes.put('/homework/done', async (c) => {
  const input = await parseJson(c, edHomeworkDoneSchema);
  if (input.done.length + input.notDone.length > MAX_PRONOTE_HOMEWORK_DONE) {
    throw badRequest(`${MAX_PRONOTE_HOMEWORK_DONE} devoirs au plus par envoi`, 'too_many_homework');
  }
  // Évaluations sans devoir : rien à cocher dans Pronote, l'état reste dans Panel.
  const inPronote = [...input.done, ...input.notDone].filter((id) => !isEvaluationId(id));
  // Seuls les devoirs retrouvés dans Pronote sont modifiés, ici et dans les tâches dérivées.
  const { studentId, found } = await (inPronote.length > 0
    ? call(c, async (session, ctx) => {
        const found = await findAssignments(session, inPronote);
        const client = getPronoteClient();
        for (const [ids, value] of [
          [input.done, true],
          [input.notDone, false],
        ] as const) {
          for (const id of ids) {
            const a = found.get(id);
            if (a) await client.setAssignmentDone(session, a.id, value);
          }
        }
        return { studentId: ctx.studentId, found };
      })
    : selectedStudent(c).then((studentId) => ({ studentId, found: NOTHING_FOUND })));
  const known = (id: number) => found.has(id) || isEvaluationId(id);
  const done = input.done.filter(known);
  const notDone = input.notDone.filter(known);
  const userId = auth(c).userId;
  const now = new Date().toISOString();
  const statements = [
    ...[...done, ...notDone]
      .filter(isEvaluationId)
      .map((id) =>
        setEvaluationDone(
          c.env.DB,
          userId,
          homeworkRef(studentId, id, 'pronote'),
          done.includes(id),
        ),
      ),
    ...done.map((id) =>
      c.env.DB.prepare(
        `UPDATE tasks SET status = 'done', completed_at = COALESCE(completed_at, ?), updated_at = ?
         WHERE user_id = ? AND source = 'ecoledirecte' AND source_ref = ?`,
      ).bind(now, now, userId, homeworkRef(studentId, id, 'pronote')),
    ),
    ...notDone.map((id) =>
      c.env.DB.prepare(
        `UPDATE tasks SET status = 'todo', completed_at = NULL, updated_at = ?
         WHERE user_id = ? AND source = 'ecoledirecte' AND source_ref = ? AND status = 'done'`,
      ).bind(now, userId, homeworkRef(studentId, id, 'pronote')),
    ),
  ];
  if (statements.length) await c.env.DB.batch(statements);
  if (done.length + notDone.length < input.done.length + input.notDone.length) {
    throw notFound('Devoir introuvable dans Pronote');
  }
  return c.json({ ok: true });
});

/** Cours au format École Directe (emploi du temps d'EDP), 14 jours au plus. */
pronoteRoutes.get('/timetable/courses', async (c) => {
  const q = query(c, edCoursesQuerySchema);
  const span = (Date.parse(q.end) - Date.parse(q.start)) / DAY_MS;
  if (!(span >= 0 && span < MAX_TIMETABLE_DAYS)) {
    throw badRequest('Période trop longue (14 jours maximum)', 'invalid_range');
  }
  return c.json({
    courses: await cached(c, `courses:${q.start}:${q.end}`, async (session) =>
      toEdCourses(
        await getPronoteClient().lessons(session, localDate(q.start), localDate(q.end, true)),
      ),
    ),
  });
});

/** Vie scolaire de la période par défaut de l'onglet (absences, retards, punitions, encouragements). */
pronoteRoutes.get('/schoollife', async (c) =>
  c.json(
    await cached(c, 'schoollife:', async (session) => {
      const client = getPronoteClient();
      const { periods, defaultPeriod } = client.tabPeriods(session, 'notebook');
      const period = defaultPeriod ?? periods[0];
      if (!period) return toEdSchoolLife(EMPTY_NOTEBOOK);
      return toEdSchoolLife(await client.notebook(session, period));
    }),
  ),
);

const EMPTY_NOTEBOOK = {
  absences: [],
  delays: [],
  punishments: [],
  observations: [],
  precautionaryMeasures: [],
};

/** Pas de documents administratifs Pronote dans l'interface : catégories vides. */
pronoteRoutes.get('/documents', (c) =>
  c.json({ administratifs: [], notes: [], viescolaire: [], entreprises: [], factures: [] }),
);

/** Discussions Pronote, présentées comme les messages reçus de la messagerie d'EDP. */
pronoteRoutes.get('/messages', async (c) => {
  const folder = c.req.query('folder') ?? 'received';
  if (folder !== 'received') {
    return c.json({
      classeurs: [],
      messages: { received: [], sent: [], archived: [], draft: [] },
    });
  }
  return c.json(
    await cached(c, 'messages:', async (session) =>
      toEdMessages((await getPronoteClient().discussions(session)).items),
    ),
  );
});

/** Une discussion et ses messages (l'ouvrir la marque comme lue dans Pronote). */
pronoteRoutes.get('/messages/:id', async (c) => {
  const id = edMessageIdSchema.safeParse(c.req.param('id'));
  if (!id.success) throw badRequest('Message invalide', 'invalid_message');
  const message = await call(c, async (session) => {
    const client = getPronoteClient();
    const { items } = await client.discussions(session);
    const ids = discussionIds(items);
    const discussion = items.find((d) => ids.get(d) === id.data);
    if (!discussion) return null;
    return toEdMessage(discussion, id.data, await client.discussionMessages(session, discussion));
  });
  if (!message) throw notFound('Message introuvable');
  await clearEdCache(c.env, auth(c).userId, `${CACHE_PREFIX}messages:`);
  return c.json(message);
});

/** Classeurs, archivage et suppression : propres à la messagerie d'École Directe. */
const unsupported = (c: Ctx) =>
  c.json(
    {
      error: {
        code: 'pronote_unsupported',
        message: 'Cette action n’est pas disponible avec Pronote.',
      },
    },
    400,
  );
for (const path of [
  '/messages/unread',
  '/messages/archive',
  '/messages/unarchive',
  '/messages/delete',
  '/messages/move',
  '/messages/send',
  '/folders',
]) {
  pronoteRoutes.post(path, unsupported);
}
pronoteRoutes.patch('/folders/:id', unsupported);
pronoteRoutes.delete('/folders/:id', unsupported);

/** Pièce jointe d'un devoir ou d'un contenu de séance, relue dans Pronote puis relayée en streaming. */
pronoteRoutes.get('/files/:type/:id', async (c) => {
  const type = edFileTypeSchema.safeParse(c.req.param('type'));
  const id = edFileIdSchema.safeParse(c.req.param('id'));
  const file = id.success ? parsePronoteFileId(id.data) : null;
  if (!type.success || !file) throw badRequest('Fichier invalide', 'invalid_file');
  const q = query(c, edFileQuerySchema);
  const upstream = await call(
    c,
    async (session) => {
      const client = getPronoteClient();
      const start = localDate(file.date);
      const end = localDate(file.date, true);
      let url: string | undefined;
      if (file.source === 'd') {
        for (const [a, owner] of assignmentIds(await client.assignments(session, start, end))) {
          if (owner === file.owner) url = a.attachments[file.index]?.url;
        }
      } else {
        for (const [r, id] of lessonResourceIds(await client.lessonContents(session, start, end))) {
          r.contents.forEach((content, ci) => {
            if (lessonContentOwner(id, ci) === file.owner) url = content.files[file.index]?.url;
          });
        }
      }
      if (!url || !/^https:\/\//.test(url)) return null;
      // Le fichier doit être servi par un espace Pronote autorisé (jamais une adresse quelconque). Le délai
      // ne vaut que jusqu'aux en-têtes : le contenu est ensuite relayé au rythme du navigateur.
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), DOWNLOAD_HEADERS_TIMEOUT_MS);
      const res = await pronoteFetch(url, { signal: abort.signal })
        .catch((err) => {
          if (err instanceof PronoteError) throw err;
          return null;
        })
        .finally(() => clearTimeout(timer));
      if (!res) throw new PronoteError('unavailable', 'download');
      if (!res.ok || !res.body) throw new PronoteError('unavailable', `http_${res.status}`);
      return res;
    },
    DOWNLOAD_LIMIT,
  );
  if (!upstream) throw notFound('Fichier introuvable');
  const headers = new Headers({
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
