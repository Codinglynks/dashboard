import { Hono, type Context } from 'hono';
import {
  revisionAvailabilityQuerySchema,
  revisionCreateSchema,
  revisionKeepSchema,
  revisionObjectivesSchema,
  revisionSessionSchema,
  revisionSyncSchema,
  revisionUpdateSchema,
  type RevisionCalendar,
  type RevisionObjectives,
  type RevisionResult,
} from '@panel/shared';
import {
  deletePlan,
  dismissChange,
  getPlan,
  listRemovals,
  listSessions,
  toPlan,
} from '../db/revision';
import { toTask } from '../db/tasks';
import { inBackground } from '../lib/background';
import { notFound, parseJson, validate } from '../lib/http';
import { auth, requireAuth } from '../lib/middleware';
import { enforceRateLimit } from '../lib/ratelimit';
import {
  createRevisionPlan,
  getAvailability,
  moveRevisionSession,
  updateRevisionPlan,
} from '../services/revision';
import { proposeObjectives } from '../services/revision-objectives';
import { sendPlan, sendSessions, syncCalendar } from '../services/revision-calendar';
import type { AppEnv } from '../types';

/** Plans de révision avant un contrôle. Les séances sont aussi des tâches : `/api/tasks` les liste et les coche. */
export const revisionRoutes = new Hono<AppEnv>();
revisionRoutes.use('*', requireAuth);

const LIMIT = { limit: 120, windowSec: 600 };
/** Chaque demande est facturée à l'utilisateur par son fournisseur d'IA. */
const OBJECTIVES_LIMIT = { limit: 20, windowSec: 600 };

async function request(c: Context<AppEnv>, google = true) {
  const { userId } = auth(c);
  await enforceRateLimit(c.env.DB, `revision:${userId}`, LIMIT.limit, LIMIT.windowSec);
  return {
    env: c.env,
    userId,
    google,
    background: (task: Promise<unknown>) => inBackground(c, task),
  };
}

/** Créneaux libres et temps occupé avant un contrôle. Aucune écriture. */
revisionRoutes.get('/availability', async (c) => {
  const q = validate(revisionAvailabilityQuerySchema, c.req.query());
  return c.json(await getAvailability(await request(c, q.google === '1'), q.examDate, q.planId));
});

/** Objectif de chaque séance, par l'IA reliée. Aucune écriture : ils sont enregistrés avec le plan. */
revisionRoutes.post('/objectives', async (c) => {
  const { userId } = auth(c);
  await enforceRateLimit(
    c.env.DB,
    `revision:objectives:${userId}`,
    OBJECTIVES_LIMIT.limit,
    OBJECTIVES_LIMIT.windowSec,
  );
  const input = await parseJson(c, revisionObjectivesSchema);
  const body: RevisionObjectives = { objectives: await proposeObjectives(c.env, userId, input) };
  return c.json(body);
});

/** Enregistre les séances validées. Un second envoi pour le même contrôle renvoie le plan existant. */
revisionRoutes.post('/plans', async (c) => {
  const { sessions, google, ...exam } = await parseJson(c, revisionCreateSchema);
  const res = await createRevisionPlan(await request(c, google), exam, sessions);
  const body: RevisionResult = {
    plan: res.plan,
    tasks: res.sessions.map(toTask),
    created: res.created,
    removals: await listRemovals(c.env.DB, auth(c).userId),
    calendarError: res.calendarError,
  };
  return c.json(body, res.created ? 201 : 200);
});

/** Nombre, durée, jour et heure des séances à faire, et contrôle si sa date a changé. */
revisionRoutes.put('/plans/:id', async (c) => {
  const { sessions, google, ...exam } = await parseJson(c, revisionUpdateSchema);
  const res = await updateRevisionPlan(await request(c, google), c.req.param('id'), exam, sessions);
  const body: RevisionResult = {
    plan: res?.plan ?? null,
    tasks: res?.sessions.map(toTask) ?? [],
    created: false,
    removals: await listRemovals(c.env.DB, auth(c).userId),
    calendarError: res?.calendarError ?? null,
  };
  return c.json(body);
});

/** Contrôle déplacé ou annulé, mais plan gardé tel quel : ce changement n'est plus signalé. */
revisionRoutes.patch('/plans/:id', async (c) => {
  const { dismissedChange } = await parseJson(c, revisionKeepSchema);
  const { env, userId } = await request(c);
  const plan = await dismissChange(env.DB, userId, c.req.param('id'), dismissedChange);
  if (!plan) throw notFound('Plan introuvable');
  return c.json({ plan: toPlan(plan) });
});

/** Supprime le plan ; ses événements sont retirés de Google Agenda, sans toucher aux autres. */
revisionRoutes.delete('/plans/:id', async (c) => {
  const { env, userId } = await request(c);
  if (!(await deletePlan(env.DB, userId, c.req.param('id')))) throw notFound('Plan introuvable');
  const { error } = await sendSessions(env, userId);
  const removals = await listRemovals(env.DB, userId);
  const body: RevisionCalendar = { removals, calendarError: removals.length > 0 ? error : null };
  return c.json(body);
});

/** Ajoute le plan à Google Agenda, ou envoie ce qui manque. Refaire l'envoi ne crée pas de doublon. */
revisionRoutes.post('/plans/:id/sync', async (c) => {
  const { env, userId } = await request(c);
  const plan = await getPlan(env.DB, userId, c.req.param('id'));
  if (!plan) throw notFound('Plan introuvable');
  const { error } = await sendPlan(env, userId, plan.id);
  const body: RevisionResult = {
    plan: toPlan(plan),
    tasks: (await listSessions(env.DB, userId, plan.id)).map(toTask),
    created: false,
    removals: await listRemovals(env.DB, userId),
    calendarError: error,
  };
  return c.json(body);
});

/** Envoie ce qui attend, puis reprend les séances déplacées ou supprimées dans Google Agenda. */
revisionRoutes.post('/sync', async (c) => {
  const { force } = await parseJson(c, revisionSyncSchema);
  const { env, userId } = await request(c);
  const { changed, error } = await syncCalendar(env, userId, force);
  return c.json({ changed, calendarError: error });
});

revisionRoutes.patch('/sessions/:id', async (c) => {
  const input = await parseJson(c, revisionSessionSchema);
  const row = await moveRevisionSession(await request(c), c.req.param('id'), input);
  return c.json({ task: toTask(row) });
});
