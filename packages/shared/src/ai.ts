import { z } from 'zod';

/** IA que l'utilisateur peut relier avec sa propre clé API (Paramètres › Connexions). */
export const AI_KEYED_PROVIDERS = ['anthropic', 'openai', 'gemini', 'mistral'] as const;
export type AiKeyedProvider = (typeof AI_KEYED_PROVIDERS)[number];
/** IA gratuite, sans clé ni compte : c'est le navigateur ou l'application Android qui l'appelle, jamais l'API. */
export const AI_KEYLESS_PROVIDER = 'ovh';
export const AI_PROVIDERS = [...AI_KEYED_PROVIDERS, AI_KEYLESS_PROVIDER] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/**
 * Accès sans clé d'OVHcloud, mesuré en décembre 2026. Les autres modèles n'acceptent qu'une requête par an sans clé, et
 * la réponse s'arrête à 500 jetons, raisonnement compris.
 */
export const AI_KEYLESS_MODEL = 'Qwen3.8-27B';
/** 1000 caractères par requête, consignes et format de réponse (22) compris. */
export const AI_KEYLESS_MAX_CHARS = 970;

export interface AiProviderInfo {
  name: string;
  /** Page où créer la clé API ; null : sans clé. */
  keyUrl: string | null;
  privacyUrl: string;
  /** Usage des données par le fournisseur, affiché sous le choix de l'IA. */
  free: string;
  /** null : pas d'offre payante dans Panel. */
  paid: string | null;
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
  ovh: {
    name: 'OVHcloud (gratuit)',
    keyUrl: null,
    privacyUrl: 'https://contract.eu.ovhapis.com/1.0/pdf/Conditions_particulieres_OVH_Stack-fr.pdf',
    free: 'pas d’entraînement sur vos données, ni par OVHcloud, ni par les éditeurs des modèles. Les modèles sont hébergés dans l’Union européenne.',
    paid: null,
    retention:
      'ni vos mails ni les réponses ne sont conservés\u00a0; l’adresse IP et la date de chaque requête le sont au moins un an.',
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

export const aiConnectSchema = z.discriminatedUnion('provider', [
  z.object({
    provider: z.enum(AI_KEYED_PROVIDERS),
    apiKey: z
      .string()
      .trim()
      .regex(/^[\x21-\x7e]{10,300}$/, 'Clé API invalide'),
  }),
  z.object({ provider: z.literal(AI_KEYLESS_PROVIDER) }),
]);

export const aiModelSchema = z.object({ model: modelId });

export interface AiMessage {
  role: 'system' | 'user';
  content: string;
}

/** Requête à l'IA sans clé : `build(text)` avec `text` raccourci jusqu'à tenir dans la limite d'OVHcloud. */
export function keylessMessages(
  system: string,
  build: (text: string) => unknown,
  text: string,
): AiMessage[] {
  const max = AI_KEYLESS_MAX_CHARS - system.length;
  let kept = text;
  let user = JSON.stringify(build(kept));
  while (user.length > max && kept) {
    // Un caractère échappé (guillemet, retour à la ligne) en compte deux : la coupe est refaite si besoin.
    kept = kept.slice(0, Math.max(0, kept.length - Math.ceil((user.length - max) / 2)));
    user = JSON.stringify(build(kept));
  }
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** Mails suivants à analyser par le navigateur ou l'application ; vide : aucun, ou analyse en pause. */
export interface KeylessMailsResponse {
  mails: { id: string; messages: AiMessage[] }[];
}

/** Mails préparés par requête : l'API n'est appelée que deux fois par groupe. */
export const KEYLESS_BATCH = 4;

/**
 * Avis de l'IA sans clé, vérifiés par l'API ; sans `answer`, la réponse était illisible. `error` : l'analyse s'est
 * arrêtée là. Un mail absent sera proposé de nouveau.
 */
export const keylessAnswersSchema = z.object({
  answers: z
    .array(z.object({ id: z.string().min(1).max(64), answer: z.unknown().optional() }))
    .max(KEYLESS_BATCH),
  error: z.enum(['quota', 'unavailable']).optional(),
});
export type KeylessAnswers = z.infer<typeof keylessAnswersSchema>;
