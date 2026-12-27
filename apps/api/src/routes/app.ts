import {
  ANDROID_CHANNELS,
  androidApkKey,
  androidManifestKey,
  androidManifestSchema,
  type AndroidChannel,
} from '@panel/shared';
import { Hono } from 'hono';
import { readRefreshToken } from '../lib/app-refresh';
import { clientNetwork, notFound } from '../lib/http';
import { enforceRateLimit, POLICIES } from '../lib/ratelimit';
import type { AppEnv } from '../types';

/** État public de l'application (sans session). */
export const appRoutes = new Hono<AppEnv>();

/**
 * Jeton de rechargement. Il change quand un admin envoie un ordre de rechargement ; un client qui le voit
 * changer recharge la page. Il est aussi renvoyé dans l'en-tête de chaque réponse (lib/app-refresh.ts) ;
 * cette route ne sert qu'à vérifier quand l'application n'a fait aucune requête depuis un moment.
 * Il ne contient aucune donnée utilisateur.
 */
appRoutes.get('/refresh', async (c) => c.json({ token: await readRefreshToken(c.env.DB, true) }));

const isAndroidChannel = (value: string): value is AndroidChannel =>
  (ANDROID_CHANNELS as readonly string[]).includes(value);

/**
 * Mises à jour de l'application Android, déposées dans R2 par le workflow android.yml. Lecture seule et sans
 * session : l'application vérifie aussi les mises à jour quand personne n'est connecté. L'APK ne contient aucun
 * secret. Sans bucket relié ou sans publication sur ce canal : 404.
 */
appRoutes.get('/android/:channel', async (c) => {
  const channel = c.req.param('channel');
  const file = isAndroidChannel(channel)
    ? await c.env.ANDROID_RELEASES?.get(androidManifestKey(channel))
    : null;
  if (!file) throw notFound('Aucune version publiée');
  return c.json(androidManifestSchema.parse(await file.json()));
});

appRoutes.get('/android/:channel/:file{[0-9]+\\.apk}', async (c) => {
  const channel = c.req.param('channel');
  const versionCode = parseInt(c.req.param('file'), 10);
  if (!c.env.ANDROID_RELEASES || !isAndroidChannel(channel)) throw notFound();
  const { limit, windowSec } = POLICIES.androidApk;
  await enforceRateLimit(c.env.DB, `android:apk:${clientNetwork(c)}`, limit, windowSec);
  const apk = await c.env.ANDROID_RELEASES.get(androidApkKey(channel, versionCode));
  if (!apk) throw notFound('Version introuvable');
  return c.body(apk.body, 200, {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Length': String(apk.size),
    'Content-Disposition': `attachment; filename="panel-${versionCode}.apk"`,
  });
});
