import { Hono } from 'hono';
import { z } from 'zod';
import type { ReleaseResponse } from '@panel/shared';
import { readRefreshToken } from '../lib/app-refresh';
import { parseJson } from '../lib/http';
import { errorSummary, logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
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
