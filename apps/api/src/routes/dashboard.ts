import { Hono } from 'hono';
import { inBackground } from '../lib/background';
import { badRequest } from '../lib/http';
import { auth, requireAuth } from '../lib/middleware';
import { buildToday, buildWeek } from '../services/dashboard';
import type { AppEnv } from '../types';

export const dashboardRoutes = new Hono<AppEnv>();
dashboardRoutes.use('*', requireAuth);

dashboardRoutes.get('/today', async (c) =>
  c.json(await buildToday(c.env, auth(c).userId, (task) => inBackground(c, task))),
);

dashboardRoutes.get('/week', async (c) => {
  const start = c.req.query('start');
  if (start !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    throw badRequest('Date invalide (YYYY-MM-DD attendu)');
  }
  return c.json(await buildWeek(c.env, auth(c).userId, start));
});
