import type { Context } from 'hono';
import { getIdentity } from '../db/users';
import type { AppEnv } from '../types';
import { forbidden, nowSec } from './http';
import { auth } from './middleware';

/** Ancienneté maximale de la connexion, ou de la confirmation du mot de passe, pour une action sensible. */
export const RECENT_AUTH_SEC = 15 * 60;

/**
 * Exigé avant d'ajouter ou de retirer un accès durable au compte : une session laissée ouverte (ou volée) ne suffit
 * pas. `graceSec` : durée d'une étape commencée quand la connexion était encore récente.
 */
export async function requireRecentAuth(c: Context<AppEnv>, graceSec = 0): Promise<void> {
  const a = auth(c);
  if (nowSec() - a.authenticatedAt <= RECENT_AUTH_SEC + graceSec) return;
  if (await getIdentity(c.env.DB, a.userId, 'password')) {
    throw forbidden(
      'Confirmez votre mot de passe pour continuer.',
      'password_confirmation_required',
    );
  }
  throw forbidden(
    'Pour continuer, déconnectez-vous puis reconnectez-vous.',
    'recent_login_required',
  );
}
