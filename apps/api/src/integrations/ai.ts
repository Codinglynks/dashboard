/**
 * IA reliée par l'utilisateur avec sa propre clé (Claude, OpenAI, Gemini, Mistral). Hôtes fixes ; ni la clé,
 * ni les mails, ni les réponses n'apparaissent dans les erreurs ou les journaux.
 */
import type { AiKeyedProvider } from '@panel/shared';

const TIMEOUT_MS = 25_000;
/** Raisonnement compris : la réponse elle-même tient en quelques dizaines de jetons par mail. */
const MAX_OUTPUT_TOKENS = 4000;

export type AiErrorCode = 'invalid_key' | 'quota' | 'unavailable' | 'bad_output';

export class AiError extends Error {
  constructor(public code: AiErrorCode) {
    super(`IA : ${code}`);
  }
}

export interface AiAuth {
  provider: AiKeyedProvider;
  apiKey: string;
}

export interface AiModel {
  id: string;
  name: string;
}

interface Api {
  base: string;
  headers: (key: string) => Record<string, string>;
  modelsPath: string;
  /** Modèles de texte à sorties structurées. */
  models: (data: unknown) => AiModel[];
  /** Modèle économique choisi par défaut : l'usage est facturé à l'utilisateur. */
  preferred: RegExp;
  request: (model: string, prompt: AiPrompt) => { path: string; body: unknown };
  /** Texte de la réponse ; null si elle est refusée ou incomplète. */
  text: (data: unknown) => string | null;
}

export interface AiPrompt {
  system: string;
  user: string;
  schema: Record<string, unknown>;
}

interface ModelList {
  data?: {
    id: string;
    name?: string;
    display_name?: string;
    capabilities?: {
      structured_outputs?: { supported?: boolean };
      completion_chat?: boolean;
    } | null;
  }[];
}

interface ChatCompletion {
  choices?: { finish_reason?: string; message?: { content?: string | null } }[];
}

const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });

const chatBody = (model: string, p: AiPrompt, maxTokens: string) => ({
  model,
  [maxTokens]: MAX_OUTPUT_TOKENS,
  messages: [
    { role: 'system', content: p.system },
    { role: 'user', content: p.user },
  ],
  response_format: {
    type: 'json_schema',
    json_schema: { name: 'reponse', strict: true, schema: p.schema },
  },
});

const chatText = (data: unknown) => {
  const choice = (data as ChatCompletion).choices?.[0];
  return choice?.finish_reason === 'stop' ? (choice.message?.content ?? null) : null;
};

const APIS: Record<AiKeyedProvider, Api> = {
  anthropic: {
    base: 'https://api.anthropic.com/v1',
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2026-10-21' }),
    modelsPath: '/models?limit=1000',
    models: (data) =>
      ((data as ModelList).data ?? [])
        .filter((m) => m.capabilities?.structured_outputs?.supported !== false)
        .map((m) => ({ id: m.id, name: m.display_name ?? m.id })),
    preferred: /^claude-haiku-[\d-]+$/,
    request: (model, p) => ({
      path: '/messages',
      body: {
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: p.system,
        messages: [{ role: 'user', content: p.user }],
        output_config: {
          // Refusé par la génération 4.5.
          ...(/-4-5(-|$)/.test(model) ? {} : { effort: 'low' }),
          format: { type: 'json_schema', schema: p.schema },
        },
      },
    }),
    text: (data) => {
      const res = data as {
        stop_reason?: string;
        content?: { type: string; text?: string }[];
      };
      if (res.stop_reason !== 'end_turn') return null;
      return res.content?.find((b) => b.type === 'text')?.text ?? null;
    },
  },
  openai: {
    base: 'https://api.openai.com/v1',
    headers: bearer,
    modelsPath: '/models',
    // La liste d'OpenAI mélange tous ses modèles, sans indiquer leurs capacités.
    models: (data) =>
      ((data as ModelList).data ?? [])
        .filter(
          (m) =>
            /^gpt-[4-9]/.test(m.id) &&
            !/audio|realtime|image|transcribe|tts|search|codex|instruct|turbo|-pro|\d{4}-\d{2}-\d{2}|^gpt-4(-|$)/.test(
              m.id,
            ),
        )
        .map((m) => ({ id: m.id, name: m.id })),
    preferred: /^gpt-[\d.]+-(luna|nano|mini)$/,
    request: (model, p) => ({
      path: '/chat/completions',
      body: chatBody(model, p, 'max_completion_tokens'),
    }),
    text: chatText,
  },
  gemini: {
    base: 'https://generativelanguage.googleapis.com/v1beta',
    headers: (key) => ({ 'x-goog-api-key': key }),
    modelsPath: '/models?pageSize=1000',
    models: (data) =>
      (
        (
          data as {
            models?: {
              name: string;
              displayName?: string;
              supportedGenerationMethods?: string[];
            }[];
          }
        ).models ?? []
      )
        .map((m) => ({ ...m, id: m.name.replace(/^models\//, '') }))
        .filter(
          (m) =>
            /^gemini-/.test(m.id) &&
            m.supportedGenerationMethods?.includes('generateContent') &&
            !/image|tts|audio|live|embedding|robotics|computer/.test(m.id),
        )
        .map((m) => ({ id: m.id, name: m.displayName ?? m.id })),
    preferred: /^gemini-[\d.]+-flash-lite$/,
    request: (model, p) => ({
      path: `/models/${encodeURIComponent(model)}:generateContent`,
      body: {
        systemInstruction: { parts: [{ text: p.system }] },
        contents: [{ role: 'user', parts: [{ text: p.user }] }],
        generationConfig: {
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          responseMimeType: 'application/json',
          responseJsonSchema: p.schema,
        },
      },
    }),
    text: (data) => {
      const c = (
        data as {
          candidates?: {
            finishReason?: string;
            content?: { parts?: { text?: string; thought?: boolean }[] };
          }[];
        }
      ).candidates?.[0];
      if (c?.finishReason !== 'STOP') return null;
      const parts = (c.content?.parts ?? []).filter((p) => !p.thought);
      return parts.map((p) => p.text ?? '').join('') || null;
    },
  },
  mistral: {
    base: 'https://api.mistral.ai/v1',
    headers: bearer,
    modelsPath: '/models',
    models: (data) => {
      const usable = ((data as ModelList).data ?? []).filter(
        (m) => m.capabilities?.completion_chat && /-latest$/.test(m.id),
      );
      return [...new Set(usable.map((m) => m.id))].map((id) => ({ id, name: id }));
    },
    preferred: /^mistral-small-latest$/,
    request: (model, p) => ({
      path: '/chat/completions',
      body: chatBody(model, p, 'max_tokens'),
    }),
    text: chatText,
  },
};

async function call(auth: AiAuth, path: string, body?: unknown): Promise<unknown> {
  const api = APIS[auth.provider];
  let res: Response;
  try {
    res = await fetch(`${api.base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...api.headers(auth.apiKey),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return await res.json();
  } catch {
    throw new AiError('unavailable');
  }
  const detail = await res.text().catch(() => '');
  // Gemini répond 400 (API_KEY_INVALID) à une clé inconnue.
  if (res.status === 401 || res.status === 403 || /API_KEY_INVALID/.test(detail)) {
    throw new AiError('invalid_key');
  }
  // Anthropic répond 400 quand le crédit est épuisé.
  if (
    res.status === 429 ||
    res.status === 402 ||
    /credit balance|insufficient_quota/.test(detail)
  ) {
    throw new AiError('quota');
  }
  throw new AiError('unavailable');
}

/** Modèles utilisables avec cette clé ; lève `invalid_key` si le fournisseur la refuse. */
export async function listAiModels(auth: AiAuth): Promise<AiModel[]> {
  const api = APIS[auth.provider];
  return api.models(await call(auth, api.modelsPath));
}

/** Modèle économique le plus récent, sinon le premier de la liste. */
export function defaultModel(provider: AiKeyedProvider, models: AiModel[]): string | null {
  const version = (id: string) => (id.match(/\d+/g) ?? []).map(Number);
  const newest = models
    .filter((m) => APIS[provider].preferred.test(m.id))
    .sort((a, b) => {
      const [va, vb] = [version(a.id), version(b.id)];
      const i = [0, 1, 2].find((n) => (va[n] ?? 0) !== (vb[n] ?? 0));
      return i === undefined ? 0 : (vb[i] ?? 0) - (va[i] ?? 0);
    });
  return (newest[0] ?? models[0])?.id ?? null;
}

/** Réponse JSON conforme à `prompt.schema`, à valider par l'appelant. */
export async function askAi(auth: AiAuth, model: string, prompt: AiPrompt): Promise<unknown> {
  const api = APIS[auth.provider];
  const { path, body } = api.request(model, prompt);
  const text = api.text(await call(auth, path, body));
  try {
    if (text) return JSON.parse(text);
  } catch {
    /* JSON incomplet */
  }
  throw new AiError('bad_output');
}
