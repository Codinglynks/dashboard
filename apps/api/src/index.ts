import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { PRIVACY_CLIENT_HEADER, type SessionInfo } from '@panel/shared';
import type { Bindings } from './env';
import { configureEd } from './integrations/ecoledirecte';
import { appRefreshMiddleware } from './lib/app-refresh';
import { gmailEnabled, googleEnabled } from './lib/google-config';
import { asEdCaller } from './lib/ed-limits';
import { clientNetwork, forbidden, HttpError, tooManyRequests, unauthorized } from './lib/http';
import { errorSummary, logEvent } from './lib/logger';
import { writeCookie } from './lib/cookies';
import { randomToken } from './lib/crypto';
import { baseMiddleware, csrfProtection } from './lib/middleware';
import { destroySession } from './lib/sessions';
import { accountRoutes } from './routes/account';
import { onboardingRoutes } from './routes/onboarding';
import { authRoutes } from './routes/auth';
import { calendarRoutes, settingsRoutes } from './routes/calendar';
import { taskRoutes } from './routes/tasks';
import { adminRoutes } from './routes/admin';
import { announcementRoutes } from './routes/announcements';
import { appRoutes } from './routes/app';
import { aiRoutes } from './routes/ai';
import { dashboardRoutes } from './routes/dashboard';
import { gmailRoutes } from './routes/gmail';
import { edAuthRoutes, edRoutes } from './routes/ecoledirecte';
import { pronoteRoutes } from './routes/pronote';
import { pushRoutes } from './routes/push';
import { revisionRoutes } from './routes/revision';
import { googleAuthRoutes, googleRoutes } from './routes/google';
import { runScheduled } from './cron';
import type { AppEnv } from './types';

export { RelayQueue } from './services/relay-queue';

export const app = new Hono<AppEnv>();

// Toute réponse indique au client s'il doit recharger la page (ordre de rechargement d'un admin).
app.use('/api/*', appRefreshMiddleware);

// Configuration minimale : sans ENCRYPTION_KEY valide, on répond clairement au lieu d'une erreur interne.
app.use('/api/*', async (c, next) => {
  if (c.req.path === '/api/health') return next();
  if (!c.env.ENCRYPTION_KEY?.trim()) {
    return c.json(
      {
        error: {
          code: 'misconfigured',
          message:
            "Configuration incomplète : le secret ENCRYPTION_KEY n'est pas défini sur le Worker panel-api.",
        },
      },
      503,
    );
  }
  return next();
});
app.use('/api/*', async (c, next) => {
  configureEd({
    apiBase: c.env.ED_API_BASE,
    relayKey: c.env.ED_RELAY_KEY,
    wireguardConf: c.env.ED_WIREGUARD_CONF,
    relayQueue: c.env.RELAY_QUEUE,
    protocol: c.env.ED_PROTOCOL,
  });
  return next();
});
// Limites générales, sans écriture en base. Celle du réseau passe avant la lecture de la session.
const LIMITER_PERIOD_SEC = 60;
app.use('/api/*', async (c, next) => {
  const { success } = await c.env.NETWORK_LIMITER.limit({ key: clientNetwork(c) });
  if (!success) throw tooManyRequests(LIMITER_PERIOD_SEC);
  return next();
});
// La plus grosse requête légitime est une photo de profil (256 Ko, encodée en base64).
app.use(
  '/api/*',
  bodyLimit({
    maxSize: 1024 * 1024,
    onError: () => {
      throw new HttpError(413, 'body_too_large', 'Requête trop volumineuse');
    },
  }),
);
app.use('/api/*', baseMiddleware);
app.use('/api/*', async (c, next) => {
  const userId = c.get('auth')?.userId;
  if (userId && !(await c.env.USER_LIMITER.limit({ key: userId })).success) {
    throw tooManyRequests(LIMITER_PERIOD_SEC);
  }
  return asEdCaller({ db: c.env.DB, userId, network: clientNetwork(c) }, next);
});
app.use('/api/*', csrfProtection);
// Tant que la politique de confidentialité en vigueur n'est pas acceptée, seules l'authentification, la
// session et l'acceptation elle-même sont accessibles. Un client qui ne sait pas afficher la page
// d'acceptation (pas d'en-tête PRIVACY_CLIENT_HEADER) est déconnecté plutôt que bloqué.
app.use('/api/*', async (c, next) => {
  const a = c.get('auth');
  const path = c.req.path;
  if (!a || a.privacyAccepted || path === '/api/health' || path === '/api/account/privacy/accept') {
    return next();
  }
  const blocked = !path.startsWith('/api/auth/');
  if (!c.req.header(PRIVACY_CLIENT_HEADER)) {
    if (!blocked && path !== '/api/auth/session') return next();
    await destroySession(c);
    logEvent(c, {
      level: 'info',
      category: 'auth',
      event: 'logout_privacy_not_accepted',
      userId: a.userId,
    });
    if (blocked) throw unauthorized();
    const csrfToken = randomToken(24);
    writeCookie(c, 'csrf', csrfToken, 24 * 3600);
    return c.json({ authenticated: false, csrfToken } satisfies SessionInfo);
  }
  if (!blocked) return next();
  return c.json(
    {
      error: {
        code: 'privacy_not_accepted',
        message: 'Vous devez accepter la politique de confidentialité pour continuer.',
      },
    },
    403,
  );
});

// Un compte admin doit avoir la double authentification : sans elle, seuls son ajout (et la création du mot de
// passe dont elle dépend), l'authentification et la session sont accessibles.
const WITHOUT_TOTP = new Set([
  'GET /api/health',
  'GET /api/account',
  'POST /api/account/password',
  'POST /api/account/reauth',
  'POST /api/account/totp/setup',
  'POST /api/account/totp/enable',
  'POST /api/account/privacy/accept',
]);
app.use('/api/*', async (c, next) => {
  if (
    !c.get('auth')?.totpSetupRequired ||
    c.req.path.startsWith('/api/auth/') ||
    WITHOUT_TOTP.has(`${c.req.method} ${c.req.path}`)
  ) {
    return next();
  }
  throw forbidden(
    'Un compte administrateur doit activer la double authentification pour continuer.',
    'totp_setup_required',
  );
});

/** Santé + état de configuration (booléens uniquement, jamais de valeur). */
app.get('/api/health', (c) =>
  c.json({
    ok: true,
    encryptionKey: Boolean(c.env.ENCRYPTION_KEY?.trim()),
    google: googleEnabled(c.env),
    gmail: gmailEnabled(c.env),
  }),
);
app.route('/api/auth', authRoutes);
app.route('/api/auth/google', googleAuthRoutes);
app.route('/api/google', googleRoutes);
app.route('/api/auth/ecoledirecte', edAuthRoutes);
app.route('/api/ecoledirecte', edRoutes);
app.route('/api/pronote', pronoteRoutes);
app.route('/api/account', accountRoutes);
app.route('/api/onboarding', onboardingRoutes);
app.route('/api/tasks', taskRoutes);
app.route('/api/revision', revisionRoutes);
app.route('/api/gmail', gmailRoutes);
app.route('/api/ai', aiRoutes);
app.route('/api/dashboard', dashboardRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/announcements', announcementRoutes);
app.route('/api/push', pushRoutes);
app.route('/api/app', appRoutes);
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
