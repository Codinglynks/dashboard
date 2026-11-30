import { Hono } from 'hono';
import type { AppEnv } from '../types';

/** État public de l'application (sans session) : lu régulièrement par les clients ouverts. */
export const appRoutes = new Hono<AppEnv>();

/**
 * Jeton de rechargement. Il change quand un admin envoie un ordre de rechargement ; un client qui le voit
 * changer recharge la page. Il ne contient aucune donnée utilisateur.
 */
appRoutes.get('/refresh', async (c) => {
  const row = await c.env.DB.prepare(
    "SELECT value FROM app_state WHERE key = 'refresh_token'",
  ).first<{
    value: string;
  }>();
  return c.json({ token: row?.value ?? '0' });
});
