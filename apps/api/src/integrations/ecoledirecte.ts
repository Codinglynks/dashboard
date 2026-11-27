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

export const ED_BASE_URL = 'https://api.ecoledirecte.com/v3';

/**
 * Base d'URL effective. Peut être remplacée (variable ED_API_BASE) par un relais HTTPS que vous
 * hébergez : École Directe bloque souvent les IP des Workers Cloudflare (HTTP 403).
 */
let baseUrl = ED_BASE_URL;

export function configureEd(override: string | undefined): void {
  const v = override?.trim();
  if (v && /^https:\/\//i.test(v)) baseUrl = v.replace(/\/+$/, '');
  else baseUrl = ED_BASE_URL;
}
/** Paramètre `v` exigé par l'API (version du client officiel). À ajuster si l'API le refuse. */
export const ED_API_VERSION = '4.75.0';
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export type EdErrorCode =
  'bad_credentials' | 'token_expired' | 'unavailable' | 'blocked' | 'mfa_failed' | 'unexpected';

export class EdError extends Error {
  constructor(
    public code: EdErrorCode,
    public edCode?: number,
  ) {
    super(`ecoledirecte:${code}${edCode !== undefined ? `:${edCode}` : ''}`);
  }
}

export interface EdStudent {
  id: number;
  name: string;
  className?: string;
}

export interface EdAccount {
  id: number;
  identifiant: string;
  /** `E` = élève, `1`/`2`/`P` = famille/parent (plusieurs élèves possibles). */
  accountType: string;
  displayName: string;
  students: EdStudent[];
}

export interface EdHomework {
  /** Identifiant stable du devoir (dédoublonnage). */
  id: string;
  subject: string;
  /** Date d'échéance (YYYY-MM-DD). */
  dueDate: string;
  done: boolean;
  /** Texte du devoir (HTML retiré), tronqué. */
  content: string;
}

export interface EdGrade {
  id: string;
  subject: string;
  title: string;
  date: string;
  value: string;
  outOf: string;
  coef: string;
  classAverage: string;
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

export interface FaToken {
  cn: string;
  cv: string;
}

function b64decode(s: string): string {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
  } catch {
    return s;
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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
  if (opts.gtkCookie) {
    headers['X-GTK'] = opts.gtkCookie;
    headers.Cookie = `GTK=${opts.gtkCookie}`;
  }
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers,
      body: `data=${encodeURIComponent(JSON.stringify(payload))}`,
    });
  } catch {
    throw new EdError('unavailable');
  }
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

/** Récupère le cookie GTK exigé par l'endpoint de connexion. */
export async function fetchGtk(): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/login.awp?gtk=1&v=${ED_API_VERSION}`, {
      headers: { 'User-Agent': USER_AGENT },
    });
  } catch {
    throw new EdError('unavailable');
  }
  // 403/429 : École Directe refuse la requête (typiquement les IP des datacenters Cloudflare).
  if (res.status === 403 || res.status === 429) throw new EdError('blocked', res.status);
  if (res.status >= 500) throw new EdError('unavailable', res.status);
  for (const line of res.headers.getSetCookie()) {
    const m = /^GTK=([^;]+)/.exec(line);
    if (m?.[1]) return m[1];
  }
  throw new EdError('unexpected', res.status);
}

interface RawAccount {
  id: number;
  identifiant?: string;
  typeCompte?: string;
  prenom?: string;
  nom?: string;
  profile?: {
    eleves?: { id: number; prenom?: string; nom?: string; classe?: { libelle?: string } }[];
  };
}

function toAccount(raw: RawAccount): EdAccount {
  const type = raw.typeCompte ?? 'E';
  const displayName = [raw.prenom, raw.nom].filter(Boolean).join(' ') || 'École Directe';
  const students: EdStudent[] =
    type === 'E'
      ? [{ id: raw.id, name: displayName }]
      : (raw.profile?.eleves ?? []).map((e) => ({
          id: e.id,
          name: [e.prenom, e.nom].filter(Boolean).join(' '),
          className: e.classe?.libelle,
        }));
  return {
    id: raw.id,
    identifiant: raw.identifiant ?? '',
    accountType: type,
    displayName,
    students,
  };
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
  const gtkCookie = opts.gtkCookie ?? (await fetchGtk());
  const { body, token } = await edPost<{ accounts?: RawAccount[] }>(
    `/login.awp?v=${ED_API_VERSION}`,
    {
      identifiant,
      // Le mot de passe est transmis encodé (URL-encoding) comme le fait le client officiel.
      motdepasse: encodeURIComponent(password),
      isReLogin: false,
      uuid: '',
      fa: opts.fa ?? [],
    },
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
  return { kind: 'ok', token, account: toAccount(raw) };
}

/** Demande la question du QCM de double authentification. */
export async function edGetQcm(token: string, gtkCookie: string): Promise<EdQcm> {
  const { body, token: next } = await edPost<{ question?: string; propositions?: string[] }>(
    `/connexion/doubleauth.awp?verbe=get&v=${ED_API_VERSION}`,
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
    `/connexion/doubleauth.awp?verbe=post&v=${ED_API_VERSION}`,
    { choix: rawChoice },
    { token, gtkCookie },
  );
  if (body.code !== 200 || !body.data?.cn || !body.data.cv)
    throw new EdError('mfa_failed', body.code);
  return { cn: body.data.cn, cv: body.data.cv };
}

interface RawHomeworkItem {
  matiere?: string;
  codeMatiere?: string;
  idDevoir?: number | string;
  effectue?: boolean;
  aFaire?: boolean;
}

interface RawDayDetail {
  matieres?: {
    matiere?: string;
    codeMatiere?: string;
    aFaire?: { idDevoir?: number | string; contenu?: string; effectue?: boolean };
  }[];
}

/**
 * Devoirs à venir. Une requête de liste + le détail (texte) pour les `maxDetailDays`
 * prochains jours seulement, afin de rester sous la limite de sous-requêtes du plan gratuit.
 */
export async function edFetchHomework(
  token: string,
  studentId: number,
  opts: { maxDetailDays?: number } = {},
): Promise<{ homework: EdHomework[]; token: string }> {
  const list = await edPost<Record<string, RawHomeworkItem[]>>(
    `/Eleves/${studentId}/cahierdetexte.awp?verbe=get&v=${ED_API_VERSION}`,
    {},
    { token },
  );
  assertOk(list.body);
  let current = list.token ?? token;
  const days = Object.entries(list.body.data ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const detailDays = new Set(days.slice(0, opts.maxDetailDays ?? 3).map(([d]) => d));
  const homework: EdHomework[] = [];

  for (const [date, items] of days) {
    let details: RawDayDetail['matieres'] = [];
    if (detailDays.has(date)) {
      try {
        const detail = await edPost<RawDayDetail>(
          `/Eleves/${studentId}/cahierdetexte/${date}.awp?verbe=get&v=${ED_API_VERSION}`,
          {},
          { token: current },
        );
        if (detail.body.code === 200) details = detail.body.data?.matieres ?? [];
        current = detail.token ?? current;
      } catch {
        /* le détail est facultatif */
      }
    }
    for (const item of items) {
      if (item.aFaire === false) continue;
      const id = String(item.idDevoir ?? `${item.codeMatiere ?? 'x'}-${date}`);
      const match = details?.find((m) => String(m.aFaire?.idDevoir ?? '') === id);
      homework.push({
        id,
        subject: item.matiere ?? 'Devoir',
        dueDate: date,
        done: item.effectue === true,
        content: match?.aFaire?.contenu
          ? stripHtml(b64decode(match.aFaire.contenu)).slice(0, 1500)
          : '',
      });
    }
  }
  return { homework, token: current };
}

interface RawGrade {
  id?: number | string;
  devoir?: string;
  libelleMatiere?: string;
  date?: string;
  valeur?: string;
  noteSur?: string;
  coef?: string;
  moyenneClasse?: string;
  nonSignificatif?: boolean;
  codeMatiere?: string;
}

export async function edFetchGrades(
  token: string,
  studentId: number,
): Promise<{ grades: EdGrade[]; token: string }> {
  const { body, token: next } = await edPost<{ notes?: RawGrade[] }>(
    `/eleves/${studentId}/notes.awp?verbe=get&v=${ED_API_VERSION}`,
    { anneeScolaire: '' },
    { token },
  );
  assertOk(body);
  const grades = (body.data?.notes ?? [])
    .filter((n) => n.valeur !== undefined && n.valeur !== '')
    .map((n, i) => ({
      id: String(n.id ?? `${n.codeMatiere ?? 'x'}-${n.date ?? i}-${n.devoir ?? ''}`),
      subject: n.libelleMatiere ?? 'Matière',
      title: n.devoir ?? '',
      date: n.date ?? '',
      value: n.valeur ?? '',
      outOf: n.noteSur ?? '20',
      coef: n.coef ?? '1',
      classAverage: n.moyenneClasse ?? '',
    }));
  return { grades, token: next ?? token };
}
