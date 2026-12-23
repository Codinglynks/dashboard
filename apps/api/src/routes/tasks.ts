import { Hono } from 'hono';
import {
  taskInputSchema,
  taskPatchSchema,
  taskStatusSchema,
  type RevisionCalendar,
  type TasksResponse,
} from '@panel/shared';
import { listPlans, listRemovals, toPlan } from '../db/revision';
import { createTask, deleteTask, getTask, listTasks, toTask, updateTask } from '../db/tasks';
import { badRequest, notFound, parseJson } from '../lib/http';
import { auth, requireAuth } from '../lib/middleware';
import { sendSessions } from '../services/revision-calendar';
import type { AppEnv } from '../types';

export const taskRoutes = new Hono<AppEnv>();
taskRoutes.use('*', requireAuth);

taskRoutes.get('/', async (c) => {
  const statusParam = c.req.query('status');
  let status: 'open' | 'todo' | 'in_progress' | 'done' | undefined;
  if (statusParam === 'open') status = 'open';
  else if (statusParam) {
    const parsed = taskStatusSchema.safeParse(statusParam);
    if (!parsed.success) throw badRequest('Statut invalide');
    status = parsed.data;
  }
  const { userId } = auth(c);
  const [rows, plans, revisionRemovals] = await Promise.all([
    listTasks(c.env.DB, userId, { status }),
    listPlans(c.env.DB, userId),
    listRemovals(c.env.DB, userId),
  ]);
  const body: TasksResponse = {
    tasks: rows.map(toTask),
    revisionPlans: plans.map(toPlan),
    revisionRemovals,
  };
  return c.json(body);
});

taskRoutes.post('/', async (c) => {
  const input = await parseJson(c, taskInputSchema);
  const row = await createTask(c.env.DB, auth(c).userId, input);
  return c.json({ task: toTask(row) }, 201);
});

taskRoutes.get('/:id', async (c) => {
  const row = await getTask(c.env.DB, auth(c).userId, c.req.param('id'));
  if (!row) throw notFound('Tâche introuvable');
  return c.json({ task: toTask(row) });
});

taskRoutes.patch('/:id', async (c) => {
  const patch = await parseJson(c, taskPatchSchema);
  const { userId } = auth(c);
  let row = await updateTask(c.env.DB, userId, c.req.param('id'), patch);
  if (row?.calendar_state) {
    // Séance de révision : son événement Google suit. En cas d'échec, elle reste à envoyer.
    await sendSessions(c.env, userId);
    row = await getTask(c.env.DB, userId, row.id);
  }
  if (!row) throw notFound('Tâche introuvable');
  return c.json({ task: toTask(row) });
});

taskRoutes.delete('/:id', async (c) => {
  const { userId } = auth(c);
  const task = await getTask(c.env.DB, userId, c.req.param('id'));
  if (!task || !(await deleteTask(c.env.DB, userId, task.id))) {
    throw notFound('Tâche introuvable');
  }
  if (!task.calendar_state) return c.json({ ok: true, removals: [], calendarError: null });
  const { error } = await sendSessions(c.env, userId);
  const removals = await listRemovals(c.env.DB, userId);
  const body: RevisionCalendar = { removals, calendarError: removals.length > 0 ? error : null };
  return c.json({ ok: true, ...body });
});
