import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Bindings } from './env';
import { HttpError } from './lib/http';
import { errorSummary, logEvent } from './lib/logger';
import { baseMiddleware, csrfProtection } from './lib/middleware';
import { accountRoutes } from './routes/account';
import { authRoutes } from './routes/auth';
import { calendarRoutes, settingsRoutes } from './routes/calendar';
import { taskRoutes } from './routes/tasks';
import { adminRoutes } from './routes/admin';
import { dashboardRoutes } from './routes/dashboard';
import { gmailRoutes } from './routes/gmail';
import { edAuthRoutes, edRoutes } from './routes/ecoledirecte';
import { googleAuthRoutes, googleRoutes } from './routes/google';
import { runScheduled } from './cron';
import type { AppEnv } from './types';

export const app = new Hono<AppEnv>();

app.use('/api/*', baseMiddleware);
app.use('/api/*', csrfProtection);

app.get('/api/health', (c) => c.json({ ok: true }));
app.route('/api/auth', authRoutes);
app.route('/api/auth/google', googleAuthRoutes);
app.route('/api/google', googleRoutes);
app.route('/api/auth/ecoledirecte', edAuthRoutes);
app.route('/api/ecoledirecte', edRoutes);
app.route('/api/account', accountRoutes);
app.route('/api/tasks', taskRoutes);
app.route('/api/gmail', gmailRoutes);
app.route('/api/dashboard', dashboardRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/calendar', calendarRoutes);
app.route('/api/settings', settingsRoutes);

app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Introuvable' } }, 404));

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json(err.toBody(), err.status, err.headers);
  if (err instanceof HTTPException) return err.getResponse();
  logEvent(c, {
    level: 'error',
    category: 'server',
    event: 'unhandled_error',
    userId: c.get('auth')?.userId ?? null,
    detail: { path: new URL(c.req.url).pathname, method: c.req.method, ...errorSummary(err) },
  });
  return c.json({ error: { code: 'internal_error', message: 'Erreur interne' } }, 500);
});

export default {
  fetch: app.fetch,
  scheduled(controller: ScheduledController, env: Bindings, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduled(controller, env));
  },
} satisfies ExportedHandler<Bindings>;
