import { Hono } from 'hono';
import { readRefreshToken } from '../lib/app-refresh';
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
