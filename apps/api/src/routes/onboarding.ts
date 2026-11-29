import { Hono } from 'hono';
import { onboardingActionSchema, reduceOnboarding } from '@panel/shared';
import { getOnboarding, saveOnboarding } from '../db/onboarding';
import { nowIso, parseJson } from '../lib/http';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import type { AppEnv } from '../types';

/**
 * Assistant de première connexion : l'état est celui de la ligne `users` de la personne connectée (jamais
 * d'identifiant dans la requête). Les transitions sont celles de `reduceOnboarding` (partagée avec le web).
 */
export const onboardingRoutes = new Hono<AppEnv>();
onboardingRoutes.use('*', requireAuth);

onboardingRoutes.get('/', async (c) => c.json(await getOnboarding(c.env.DB, auth(c).userId)));

onboardingRoutes.patch('/', async (c) => {
  const a = auth(c);
  const action = await parseJson(c, onboardingActionSchema);
  const current = await getOnboarding(c.env.DB, a.userId);
  const next = reduceOnboarding(current, action, nowIso());
  // Hors statut `pending`, l'action est sans effet (onglet resté ouvert) : on renvoie l'état tel quel.
  if (next !== current) {
    await saveOnboarding(c.env.DB, a.userId, next);
    const events = {
      skip: 'onboarding_skipped',
      complete: 'onboarding_completed',
      dismiss: 'onboarding_dismissed',
      restart: 'onboarding_restarted',
    } as const;
    if (action.type in events) {
      logEvent(c, {
        level: 'info',
        category: 'auth',
        event: events[action.type as keyof typeof events],
        userId: a.userId,
        detail: action.type === 'skip' ? { step: action.from } : undefined,
      });
    }
  }
  return c.json(next);
});
