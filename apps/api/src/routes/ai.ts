import { Hono } from 'hono';
import {
  AI_KEYLESS_MODEL,
  AI_KEYLESS_PROVIDER,
  aiConnectSchema,
  aiModelSchema,
  type AiModelsResponse,
  type AiSettingsResponse,
} from '@panel/shared';
import {
  deleteAiSettings,
  finishAnalysis,
  getAiAccess,
  getAiSettings,
  saveAiSettings,
  setAiModel,
} from '../db/ai';
import { AiError, defaultModel, listAiModels, type AiAuth } from '../integrations/ai';
import { badRequest, HttpError, notFound, parseJson } from '../lib/http';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { enforceRateLimit } from '../lib/ratelimit';
import { aiHttpError } from '../services/ai';
import type { AppEnv } from '../types';

export const aiRoutes = new Hono<AppEnv>();
aiRoutes.use('*', requireAuth);

async function modelsOf(access: AiAuth) {
  try {
    return await listAiModels(access);
  } catch (err) {
    throw err instanceof AiError ? aiHttpError(err) : err;
  }
}

const noAi = () => notFound('Aucune IA reliée', 'ai_not_linked');

aiRoutes.get('/', async (c) => {
  const body: AiSettingsResponse = { settings: await getAiSettings(c.env.DB, auth(c).userId) };
  return c.json(body);
});

/**
 * Relie une IA : la clé est vérifiée en lisant la liste des modèles (gratuit), puis enregistrée chiffrée. L'IA sans
 * clé n'est pas contactée : seul le navigateur l'appelle.
 */
aiRoutes.put('/', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `ai:connect:${a.userId}`, 10, 600);
  const access = await parseJson(c, aiConnectSchema);
  if (access.provider === AI_KEYLESS_PROVIDER) {
    await saveAiSettings(c.env, a.userId, { ...access, apiKey: '', model: AI_KEYLESS_MODEL });
  } else {
    const model = defaultModel(access.provider, await modelsOf(access));
    if (!model) throw badRequest('Aucun modèle utilisable avec cette clé.', 'ai_no_model');
    await saveAiSettings(c.env, a.userId, { ...access, model });
  }
  logEvent(c, {
    level: 'info',
    category: 'auth',
    event: 'ai_linked',
    userId: a.userId,
    detail: { provider: access.provider },
  });
  const body: AiSettingsResponse = { settings: await getAiSettings(c.env.DB, a.userId) };
  return c.json(body);
});

aiRoutes.get('/models', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `ai:models:${a.userId}`, 60, 600);
  const access = await getAiAccess(c.env, a.userId);
  if (!access) throw noAi();
  try {
    const body: AiModelsResponse = { models: await modelsOf(access) };
    return c.json(body);
  } catch (err) {
    if (err instanceof HttpError && err.code === 'ai_invalid_key') {
      await finishAnalysis(c.env.DB, a.userId, 'invalid_key');
    }
    throw err;
  }
});

aiRoutes.patch('/', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `ai:models:${a.userId}`, 60, 600);
  const { model } = await parseJson(c, aiModelSchema);
  const access = await getAiAccess(c.env, a.userId);
  if (!access) throw noAi();
  if (!(await modelsOf(access)).some((m) => m.id === model)) {
    throw badRequest('Modèle inconnu', 'ai_unknown_model');
  }
  await setAiModel(c.env.DB, a.userId, model);
  const body: AiSettingsResponse = { settings: await getAiSettings(c.env.DB, a.userId) };
  return c.json(body);
});

aiRoutes.delete('/', async (c) => {
  const a = auth(c);
  await deleteAiSettings(c.env.DB, a.userId);
  logEvent(c, { level: 'info', category: 'auth', event: 'ai_unlinked', userId: a.userId });
  return c.json({ ok: true });
});
