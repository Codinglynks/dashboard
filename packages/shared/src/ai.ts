import { z } from 'zod';

/** IA que l'utilisateur peut relier avec sa propre clé API (Paramètres › Connexions). */
export const AI_PROVIDERS = ['anthropic', 'openai', 'gemini', 'mistral'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export interface AiProviderInfo {
  name: string;
  /** Page où créer la clé API. */
  keyUrl: string;
  privacyUrl: string;
  /** Usage des données par le fournisseur, affiché sous le choix de l'IA. */
  free: string;
  paid: string;
  retention: string;
}

/** Les conditions des fournisseurs changent : à relire et à redater à chaque modification. */
export const AI_TERMS_CHECKED = 'décembre 2026';

export const AI_PROVIDER_INFO: Record<AiProvider, AiProviderInfo> = {
  anthropic: {
    name: 'Claude (Anthropic)',
    keyUrl: 'https://platform.claude.com/settings/keys',
    privacyUrl: 'https://www.anthropic.com/legal/privacy',
    free: 'pas d’entraînement sur vos données\u00a0; les conditions de l’API ne distinguent pas les crédits offerts de l’usage payant.',
    paid: 'pas d’entraînement sur vos données.',
    retention: 'environ 30 jours.',
  },
  openai: {
    name: 'OpenAI (ChatGPT)',
    keyUrl: 'https://platform.openai.com/api-keys',
    privacyUrl: 'https://openai.com/policies/privacy-policy/',
    free: 'les jetons gratuits quotidiens supposent d’accepter le partage : vos données peuvent alors servir à l’entraînement.',
    paid: 'pas d’entraînement sur vos données, sauf si vous activez le partage dans votre compte OpenAI.',
    retention: '30 jours au plus, pour détecter les abus.',
  },
  gemini: {
    name: 'Gemini (Google)',
    keyUrl: 'https://aistudio.google.com/apikey',
    privacyUrl: 'https://ai.google.dev/gemini-api/terms',
    free: 'vos données peuvent servir à améliorer les produits de Google et être relues par des personnes. Google déconseille d’y envoyer des informations personnelles.',
    paid: 'pas d’entraînement sur vos données (la facturation doit être active sur le projet Google Cloud de la clé).',
    retention: 'durée limitée, pour détecter les abus.',
  },
  mistral: {
    name: 'Mistral',
    keyUrl: 'https://console.mistral.ai/api-keys',
    privacyUrl: 'https://legal.mistral.ai/terms/privacy-policy',
    free: 'avec l’offre Experiment, vos données peuvent servir à l’entraînement, sauf si vous le désactivez dans la console Mistral (menu Privacy).',
    paid: 'avec l’offre Scale, pas d’entraînement sur vos données par défaut.',
    retention: '30 jours, pour détecter les abus.',
  },
};

/** `invalid_key` : analyse suspendue jusqu'à une nouvelle clé ; les autres erreurs sont retentées plus tard. */
export type AiStatus = 'ok' | 'invalid_key' | 'quota' | 'error';

export interface AiSettings {
  provider: AiProvider;
  model: string;
  status: AiStatus;
}

export interface AiSettingsResponse {
  /** null : aucune IA reliée. La clé n'est jamais renvoyée. */
  settings: AiSettings | null;
}

export interface AiModelsResponse {
  models: { id: string; name: string }[];
}

const modelId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/, 'Modèle invalide');

export const aiConnectSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  apiKey: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]{10,300}$/, 'Clé API invalide'),
});

export const aiModelSchema = z.object({ model: modelId });
