import { Hono } from 'hono';
import { z } from 'zod';
import {
  ANDROID_CHANNELS,
  androidApkKey,
  type AndroidChannel,
  type AndroidMinimum,
  type ReleaseResponse,
} from '@panel/shared';
import { readRefreshToken } from '../lib/app-refresh';
import { clientNetwork, notFound, parseJson } from '../lib/http';
import { errorSummary, logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { enforceRateLimit, POLICIES } from '../lib/ratelimit';
import { readAndroidManifest, readAndroidMinimum } from '../services/android';
import { getLatestRelease, isReleaseUnread, markReleaseSeen } from '../services/releases';
import type { AppEnv } from '../types';

/** État de l'application : ordre de rechargement (public) et dernière version publiée (session requise). */
export const appRoutes = new Hono<AppEnv>();

/**
 * Jeton de rechargement. Il change quand un admin envoie un ordre de rechargement ; un client qui le voit
 * changer recharge la page. Il est aussi renvoyé dans l'en-tête de chaque réponse (lib/app-refresh.ts) ;
 * cette route ne sert qu'à vérifier quand l'application n'a fait aucune requête depuis un moment.
 * Il ne contient aucune donnée utilisateur.
 */
appRoutes.get('/refresh', async (c) => c.json({ token: await readRefreshToken(c.env.DB, true) }));

/** Dernière release GitHub et ses commits. Un déploiement sans release (hotfix) ne change pas cette réponse. */
appRoutes.get('/release', requireAuth, async (c) => {
  const { userId } = auth(c);
  const release = await getLatestRelease(c.env, (err) => {
    void logEvent(c, {
      level: 'warn',
      category: 'server',
      event: 'release_check_failed',
      detail: errorSummary(err),
    });
  });
  return c.json({
    release,
    unread: release !== null && (await isReleaseUnread(c.env.DB, userId, release)),
  } satisfies ReleaseResponse);
});

appRoutes.post('/release/seen', requireAuth, async (c) => {
  const { tag } = await parseJson(c, z.object({ tag: z.string().min(1).max(200) }));
  await markReleaseSeen(c.env.DB, auth(c).userId, tag);
  return c.json({ ok: true });
});

const isAndroidChannel = (value: string): value is AndroidChannel =>
  (ANDROID_CHANNELS as readonly string[]).includes(value);

/** Version nécessaire (Admin) : l'application la lit elle-même et, plus ancienne, n'affiche plus que sa mise à jour. */
appRoutes.get('/android/minimum', async (c) =>
  c.json({ version: await readAndroidMinimum(c.env.DB) } satisfies AndroidMinimum),
);

/**
 * Mises à jour de l'application Android, déposées dans KV par le workflow android.yml. Lecture seule et sans
 * session : l'application vérifie aussi les mises à jour quand personne n'est connecté. L'APK ne contient aucun
 * secret. Sans espace KV relié ou sans publication sur ce canal : 404.
 */
appRoutes.get('/android/:channel', async (c) => {
  const channel = c.req.param('channel');
  const manifest = isAndroidChannel(channel) ? await readAndroidManifest(c.env, channel) : null;
  if (!manifest) throw notFound('Aucune version publiée');
  return c.json(manifest);
});

appRoutes.get('/android/:channel/:file{[0-9]+\\.apk}', async (c) => {
  const channel = c.req.param('channel');
  const versionCode = parseInt(c.req.param('file'), 10);
  if (!c.env.ANDROID_RELEASES || !isAndroidChannel(channel)) throw notFound();
  const { limit, windowSec } = POLICIES.androidApk;
  await enforceRateLimit(c.env.DB, `android:apk:${clientNetwork(c)}`, limit, windowSec);
  const apk = await c.env.ANDROID_RELEASES.get(androidApkKey(channel, versionCode), 'arrayBuffer');
  if (!apk) throw notFound('Version introuvable');
  return c.body(apk, 200, {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Length': String(apk.byteLength),
    'Content-Disposition': `attachment; filename="panel-${versionCode}.apk"`,
  });
});
