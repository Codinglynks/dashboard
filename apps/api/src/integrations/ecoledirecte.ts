import {
  b64decode,
  buildHomework,
  ED_BASE_URL,
  ED_MAX_DETAIL_DAYS,
  edPaths,
  formBody,
  homeworkDays,
  loginPayload,
  normalizeGrades,
  toEdAccount,
  type EdAccount,
  type EdGrade,
  type EdHomework,
  type FaToken,
  type RawDayDetail,
  type RawEdAccount,
  type RawGrade,
  type RawHomeworkItem,
} from '@panel/shared';

export { ED_BASE_URL };
export type { EdAccount, EdGrade, EdHomework, EdStudent, FaToken } from '@panel/shared';

/**
 * Client de l'API PRIVÉE École Directe (api.ecoledirecte.com, v3).
 *
 * ⚠️ API non officielle, non documentée par l'éditeur : elle peut changer sans préavis.
 * Référence communautaire : https://github.com/Scolup/docsdirecte
 * Tout le code dépendant de cette API est isolé dans ce fichier ; le reste de l'application
 * ne manipule que les types normalisés ci-dessous (EdAccount, EdHomework, EdGrade).
 *
 * Aucune donnée sensible n'est journalisée ici (mot de passe, jeton, réponses du QCM).
 */

/**
 * Transport vers École Directe. École Directe bloque souvent les IP des Workers Cloudflare (HTTP 403) :
 *  - par défaut, appels directs ;
 *  - `ED_PROXY=corsfix` + secret `CORSFIX_API_KEY` : appels via Corsfix côté serveur (plan Corsfix actif requis ;
 *    le palier gratuit n'est ouvert qu'au SDK navigateur) ;
 *  - `ED_API_BASE` : relais HTTPS à vous (le chemin est ajouté à la base).
 */
export interface EdTransportConfig {
  apiBase?: string;
  proxy?: string;
  corsfixKey?: string;
  /** Origine du site, envoyée à Corsfix en l'absence de clé API. */
  origin?: string;
}

const CORSFIX_URL = 'https://proxy.corsfix.com/';

let relayBase: string | undefined;
let corsfix = false;
/** Clé API Corsfix (secret Worker) : envoyée UNIQUEMENT à proxy.corsfix.com. */
let corsfixKey: string | undefined;
let proxyOrigin: string | undefined;

export function configureEd(cfg: EdTransportConfig = {}): void {
  const base = cfg.apiBase?.trim();
  relayBase = base && /^https:\/\//i.test(base) ? base.replace(/\/+$/, '') : undefined;
  corsfix = !relayBase && cfg.proxy?.trim().toLowerCase() === 'corsfix';
  corsfixKey = corsfix ? cfg.corsfixKey?.trim() || undefined : undefined;
  proxyOrigin = relayBase || corsfix ? cfg.origin : undefined;
}

/** Vrai si le serveur peut joindre École Directe par un chemin non bloqué (relais ou Corsfix avec clé). */
export function edServerReachable(cfg: EdTransportConfig): boolean {
  const base = cfg.apiBase?.trim();
  if (base && /^https:\/\//i.test(base)) return true;
  return cfg.proxy?.trim().toLowerCase() === 'corsfix' && Boolean(cfg.corsfixKey?.trim());
}

/** URL effective d'un chemin École Directe (`/login.awp?v=…`). */
function edUrl(path: string): string {
  if (corsfix) return `${CORSFIX_URL}?url=${encodeURIComponent(`${ED_BASE_URL}${path}`)}`;
  return `${relayBase ?? ED_BASE_URL}${path}`;
}

/** Avec une clé API Corsfix, l'Origin n'est pas nécessaire ; sinon le domaine doit être enregistré chez Corsfix. */
function applyProxyHeaders(headers: Record<string, string>): void {
  if (corsfixKey) headers['x-corsfix-key'] = corsfixKey;
  else if (proxyOrigin) headers.Origin = proxyOrigin;
}

const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export type EdErrorCode =
  | 'bad_credentials'
  | 'token_expired'
  | 'unavailable'
  | 'blocked'
  | 'proxy'
  | 'mfa_failed'
  | 'unexpected';

export class EdError extends Error {
  constructor(
    public code: EdErrorCode,
    public edCode?: number,
    /** Précision du proxy (ex. statut Corsfix : no_active_plan, invalid_api_key, invalid_origin). */
    public detail?: string,
  ) {
    super(`ecoledirecte:${code}${edCode !== undefined ? `:${edCode}` : ''}`);
  }
}

export interface EdLoginSuccess {
  kind: 'ok';
  token: string;
  account: EdAccount;
}
export interface EdLoginMfa {
  kind: 'mfa';
  token: string;
  gtkCookie: string;
}
export type EdLoginResult = EdLoginSuccess | EdLoginMfa;

export interface EdQcm {
  question: string;
  /** Propositions décodées (affichage). */
  propositions: string[];
  /** Propositions telles que renvoyées (base64), à retransmettre pour répondre. */
  rawPropositions: string[];
  token: string;
}

interface EdEnvelope<T = unknown> {
  code: number;
  token?: string;
  message?: string;
  data?: T;
}

async function edPost<T>(
  path: string,
  payload: unknown,
  opts: { token?: string; gtkCookie?: string } = {},
): Promise<{ body: EdEnvelope<T>; token: string | undefined }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent': USER_AGENT,
    Accept: 'application/json, text/plain, */*',
  };
  if (opts.token) headers['X-Token'] = opts.token;
  applyProxyHeaders(headers);
  if (opts.gtkCookie) {
    headers['X-GTK'] = opts.gtkCookie;
    headers.Cookie = `GTK=${opts.gtkCookie}`;
  }
  let res: Response;
  try {
    res = await fetch(edUrl(path), {
      method: 'POST',
      headers,
      body: formBody(payload),
    });
  } catch {
    throw new EdError('unavailable');
  }
  // Corsfix signale ses propres refus (domaine non enregistré, plan inactif, quota) via x-corsfix-status.
  const proxyStatus = res.headers.get('x-corsfix-status');
  if (proxyStatus && res.status >= 400) throw new EdError('proxy', res.status, proxyStatus);
  if (res.status === 403 || res.status === 429) throw new EdError('blocked', res.status);
  if (res.status >= 500) throw new EdError('unavailable', res.status);
  let body: EdEnvelope<T>;
  try {
    body = (await res.json()) as EdEnvelope<T>;
  } catch {
    throw new EdError('unexpected', res.status);
  }
  // L'API renouvelle le jeton à chaque réponse (en-tête `x-token`).
  return { body, token: res.headers.get('x-token') ?? body.token ?? opts.token };
}

function assertOk(body: EdEnvelope): void {
  if (body.code === 200) return;
  // 520/525 : jeton invalide ou expiré.
  if (body.code === 520 || body.code === 525 || body.code === 403) {
    throw new EdError('token_expired', body.code);
  }
  throw new EdError('unexpected', body.code);
}

/**
 * Récupère le cookie GTK (best effort). Il n'est pas exigé par l'API pour se connecter et n'est pas
 * transmissible par un proxy : en cas d'absence on continue sans (retourne undefined).
 */
export async function fetchGtk(): Promise<string | undefined> {
  const headers: Record<string, string> = { 'User-Agent': USER_AGENT };
  applyProxyHeaders(headers);
  let res: Response;
  try {
    res = await fetch(edUrl(edPaths.gtk()), { headers });
  } catch {
    return undefined;
  }
  for (const line of res.headers.getSetCookie()) {
    const m = /^GTK=([^;]+)/.exec(line);
    if (m?.[1]) return m[1];
  }
  return undefined;
}

/**
 * Connexion. Le mot de passe n'est jamais stocké : il n'est transmis qu'à École Directe.
 * Retourne `mfa` quand l'API demande la double authentification (code 250).
 */
export async function edLogin(
  identifiant: string,
  password: string,
  opts: { fa?: FaToken[]; gtkCookie?: string } = {},
): Promise<EdLoginResult> {
  const gtkCookie = opts.gtkCookie ?? (await fetchGtk()) ?? '';
  const { body, token } = await edPost<{ accounts?: RawEdAccount[] }>(
    edPaths.login(),
    loginPayload(identifiant, password, opts.fa),
    { gtkCookie },
  );
  if (body.code === 250) {
    if (!token) throw new EdError('unexpected', 250);
    return { kind: 'mfa', token, gtkCookie };
  }
  if (body.code === 505 || body.code === 522) throw new EdError('bad_credentials', body.code);
  if (body.code === 74 || body.code === 535) throw new EdError('blocked', body.code);
  if (body.code !== 200) throw new EdError('unexpected', body.code);
  const raw = body.data?.accounts?.[0];
  if (!raw || !token) throw new EdError('unexpected', 200);
  return { kind: 'ok', token, account: toEdAccount(raw) };
}

/** Demande la question du QCM de double authentification. */
export async function edGetQcm(token: string, gtkCookie: string): Promise<EdQcm> {
  const { body, token: next } = await edPost<{ question?: string; propositions?: string[] }>(
    edPaths.qcmGet(),
    {},
    { token, gtkCookie },
  );
  assertOk(body);
  const q = body.data;
  if (!q?.question || !Array.isArray(q.propositions)) throw new EdError('unexpected', body.code);
  return {
    question: b64decode(q.question),
    propositions: q.propositions.map(b64decode),
    rawPropositions: q.propositions,
    token: next ?? token,
  };
}

/** Soumet la réponse au QCM ; retourne les valeurs `cn`/`cv` à fournir ensuite au login. */
export async function edAnswerQcm(
  token: string,
  gtkCookie: string,
  rawChoice: string,
): Promise<FaToken> {
  const { body } = await edPost<{ cn?: string; cv?: string }>(
    edPaths.qcmPost(),
    { choix: rawChoice },
    { token, gtkCookie },
  );
  if (body.code !== 200 || !body.data?.cn || !body.data.cv) {
    throw new EdError('mfa_failed', body.code);
  }
  return { cn: body.data.cn, cv: body.data.cv };
}

/**
 * Devoirs à venir. Une requête de liste + le détail (texte) pour les prochains jours
 * seulement, afin de rester sous la limite de sous-requêtes du plan gratuit.
 */
export async function edFetchHomework(
  token: string,
  studentId: number,
  opts: { maxDetailDays?: number } = {},
): Promise<{ homework: EdHomework[]; token: string }> {
  const list = await edPost<Record<string, RawHomeworkItem[]>>(
    edPaths.homework(studentId),
    {},
    { token },
  );
  assertOk(list.body);
  let current = list.token ?? token;
  const days = homeworkDays(list.body.data);
  const detailsByDate: Record<string, RawDayDetail['matieres']> = {};
  for (const [date] of days.slice(0, opts.maxDetailDays ?? ED_MAX_DETAIL_DAYS)) {
    try {
      const detail = await edPost<RawDayDetail>(
        edPaths.homeworkDay(studentId, date),
        {},
        { token: current },
      );
      if (detail.body.code === 200) detailsByDate[date] = detail.body.data?.matieres ?? [];
      current = detail.token ?? current;
    } catch {
      /* le détail est facultatif */
    }
  }
  return { homework: buildHomework(days, detailsByDate), token: current };
}

export async function edFetchGrades(
  token: string,
  studentId: number,
): Promise<{ grades: EdGrade[]; token: string }> {
  const { body, token: next } = await edPost<{ notes?: RawGrade[] }>(
    edPaths.grades(studentId),
    { anneeScolaire: '' },
    { token },
  );
  assertOk(body);
  return { grades: normalizeGrades(body.data?.notes), token: next ?? token };
}
