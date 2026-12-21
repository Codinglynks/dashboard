import { Hono } from 'hono';
import type { AnnouncementsResponse } from '@panel/shared';
import { nowIso, notFound } from '../lib/http';
import { auth, requireAuth } from '../lib/middleware';
import { listUserAnnouncements } from '../services/announcements';
import type { AppEnv } from '../types';

/**
 * Annonces des admins, côté utilisateur : annonces actives non lues (affichées à l'ouverture de l'application)
 * et annonces « urgent » actives (bandeau). Une annonce fermée est marquée comme lue.
 */
export const announcementRoutes = new Hono<AppEnv>();
announcementRoutes.use('*', requireAuth);

announcementRoutes.get('/', async (c) =>
  c.json(
    (await listUserAnnouncements(
      c.env.DB,
      auth(c).userId,
      nowIso(),
    )) satisfies AnnouncementsResponse,
  ),
);

announcementRoutes.post('/:id/read', async (c) => {
  const now = nowIso();
  const id = c.req.param('id');
  const exists = await c.env.DB.prepare(
    'SELECT 1 FROM announcements WHERE id = ? AND active = 1 AND (expires_at IS NULL OR expires_at > ?)',
  )
    .bind(id, now)
    .first();
  if (!exists) throw notFound('Annonce introuvable');
  await c.env.DB.prepare(
    `INSERT INTO announcement_reads (announcement_id, user_id, read_at) VALUES (?, ?, ?)
     ON CONFLICT (announcement_id, user_id) DO NOTHING`,
  )
    .bind(id, auth(c).userId, now)
    .run();
  return c.json({ ok: true });
});
