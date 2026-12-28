import { Hono } from 'hono';
import { z } from 'zod';
import {
  apnsSubscriptionSchema,
  fcmSubscriptionSchema,
  pushSettingsSchema,
  pushSubscriptionSchema,
  type PushStatus,
} from '@panel/shared';
import { deleteSessionSubscription, savePushSettings, saveSubscription } from '../db/push';
import { apnsKey } from '../lib/apns';
import { fcmAccount } from '../lib/fcm';
import { conflict, HttpError, notFound, parseJson } from '../lib/http';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { appOrigin } from '../lib/origin';
import { enforceRateLimit } from '../lib/ratelimit';
import { getPushStatus, sendPush } from '../services/push';
import type { AppEnv } from '../types';

/** Notifications push : abonnement de l'appareil (celui de la session) et alertes choisies pour le compte. */
export const pushRoutes = new Hono<AppEnv>();
pushRoutes.use('*', requireAuth);

pushRoutes.get('/', async (c) =>
  c.json((await getPushStatus(c.env, auth(c).userId)) satisfies PushStatus),
);

pushRoutes.patch('/settings', async (c) => {
  const { userId } = auth(c);
  await savePushSettings(c.env.DB, userId, await parseJson(c, pushSettingsSchema));
  return c.json((await getPushStatus(c.env, userId)) satisfies PushStatus);
});

pushRoutes.put('/subscription', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `push:subscribe:${a.userId}`, 60, 600);
  const subscription = await parseJson(
    c,
    z.union([pushSubscriptionSchema, fcmSubscriptionSchema, apnsSubscriptionSchema]),
  );
  if ('fid' in subscription && !fcmAccount(c.env)) {
    throw conflict('Les notifications de l’application ne sont pas configurées.', 'fcm_disabled');
  }
  if ('deviceToken' in subscription && !apnsKey(c.env)) {
    throw conflict('Les notifications de l’application ne sont pas configurées.', 'apns_disabled');
  }
  await saveSubscription(c.env, a.userId, a.sessionId, { ...subscription, origin: appOrigin(c) });
  return c.json({ ok: true });
});

pushRoutes.delete('/subscription', async (c) => {
  const a = auth(c);
  await deleteSessionSubscription(c.env.DB, a.sessionId);
  logEvent(c, { level: 'info', category: 'auth', event: 'push_disabled', userId: a.userId });
  return c.json({ ok: true });
});

/** Notification d'essai, sur l'appareil de la session seulement. */
pushRoutes.post('/test', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `push:test:${a.userId}`, 10, 600);
  const message = {
    title: 'Notifications activées',
    body: 'Panel vous préviendra sur cet appareil.',
    url: '/app/-/settings/notifications',
    tag: 'test',
  };
  const { sessionId } = a;
  const sent = await sendPush(c.env, a.userId, 'test', message, { ttlSec: 300, sessionId });
  if (sent > 0) return c.json({ ok: true });
  const status = await c.env.DB.prepare('SELECT 1 FROM push_subscriptions WHERE session_id = ?')
    .bind(sessionId)
    .first();
  if (!status) {
    throw notFound(
      'Cet appareil n’est plus abonné : désactivez puis réactivez les notifications.',
      'push_not_subscribed',
    );
  }
  throw new HttpError(
    502,
    'push_unavailable',
    'Le service de notifications ne répond pas. Réessayez plus tard.',
  );
});
