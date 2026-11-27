import { Hono } from 'hono';
import { taskInputSchema, taskPatchSchema, taskStatusSchema } from '@panel/shared';
import { createTask, deleteTask, getTask, listTasks, toTask, updateTask } from '../db/tasks';
import { badRequest, notFound, parseJson } from '../lib/http';
import { auth, requireAuth } from '../lib/middleware';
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
  const rows = await listTasks(c.env.DB, auth(c).userId, { status });
  return c.json({ tasks: rows.map(toTask) });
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
  const row = await updateTask(c.env.DB, auth(c).userId, c.req.param('id'), patch);
  if (!row) throw notFound('Tâche introuvable');
  return c.json({ task: toTask(row) });
});

taskRoutes.delete('/:id', async (c) => {
  const ok = await deleteTask(c.env.DB, auth(c).userId, c.req.param('id'));
  if (!ok) throw notFound('Tâche introuvable');
  return c.json({ ok: true });
});
