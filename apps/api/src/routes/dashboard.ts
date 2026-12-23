import { Hono } from 'hono';
import { badRequest, inBackground } from '../lib/http';
import { auth, requireAuth } from '../lib/middleware';
import { buildSlots, buildToday, buildTravel, buildWeek } from '../services/dashboard';
import type { AppEnv } from '../types';

export const dashboardRoutes = new Hono<AppEnv>();
dashboardRoutes.use('*', requireAuth);

function weekStart(start: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    throw badRequest('Date invalide (YYYY-MM-DD attendu)');
  }
  return start;
}

dashboardRoutes.get('/today', async (c) => c.json(await buildToday(c.env, auth(c).userId)));

dashboardRoutes.get('/today/slots', async (c) =>
  c.json(await buildSlots(c.env, auth(c).userId, (p) => inBackground(c, p))),
);

dashboardRoutes.get('/week', async (c) => {
  const start = c.req.query('start');
  return c.json(await buildWeek(c.env, auth(c).userId, start && weekStart(start)));
});

dashboardRoutes.get('/week/slots', async (c) => {
  const start = weekStart(c.req.query('start') ?? '');
  return c.json(await buildSlots(c.env, auth(c).userId, (p) => inBackground(c, p), start));
});

dashboardRoutes.get('/week/travel', async (c) => {
  const start = weekStart(c.req.query('start') ?? '');
  return c.json(await buildTravel(c.env, auth(c).userId, (p) => inBackground(c, p), start));
});
