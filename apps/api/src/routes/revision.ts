import { Hono, type Context } from 'hono';
import {
  revisionAvailabilityQuerySchema,
  revisionCreateSchema,
  revisionSessionSchema,
  revisionUpdateSchema,
  type RevisionResult,
} from '@panel/shared';
import { deletePlan } from '../db/revision';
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
import type { AppEnv } from '../types';

/** Plans de révision avant un contrôle. Les séances sont aussi des tâches : `/api/tasks` les liste et les coche. */
export const revisionRoutes = new Hono<AppEnv>();
revisionRoutes.use('*', requireAuth);

const LIMIT = { limit: 120, windowSec: 600 };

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

/** Enregistre les séances validées. Un second envoi pour le même contrôle renvoie le plan existant. */
revisionRoutes.post('/plans', async (c) => {
  const { sessions, google, ...exam } = await parseJson(c, revisionCreateSchema);
  const res = await createRevisionPlan(await request(c, google), exam, sessions);
  const body: RevisionResult = {
    plan: res.plan,
    tasks: res.sessions.map(toTask),
    created: res.created,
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
  };
  return c.json(body);
});

revisionRoutes.delete('/plans/:id', async (c) => {
  if (!(await deletePlan(c.env.DB, auth(c).userId, c.req.param('id')))) {
    throw notFound('Plan introuvable');
  }
  return c.json({ ok: true });
});

revisionRoutes.patch('/sessions/:id', async (c) => {
  const input = await parseJson(c, revisionSessionSchema);
  const row = await moveRevisionSession(await request(c), c.req.param('id'), input);
  return c.json({ task: toTask(row) });
});
