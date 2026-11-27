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

/**
 * Client École Directe exécuté DANS LE NAVIGATEUR.
 *
 * École Directe bloque les IP des Workers Cloudflare ; les appels partent donc de votre navigateur
 * (votre IP) vers api.ecoledirecte.com. L'API n'envoyant pas d'en-têtes CORS pour notre origine,
 * il faut une extension « anti-CORS » activée pour api.ecoledirecte.com UNIQUEMENT.
 *
 * Le mot de passe École Directe ne transite jamais par le serveur Panel : il va directement du
 * navigateur à École Directe. Le serveur ne reçoit que le résultat (compte, devoirs, notes).
 */

export type EdBrowserErrorCode =
  'cors' | 'bad_credentials' | 'token_expired' | 'mfa_failed' | 'blocked' | 'unexpected';

export class EdBrowserError extends Error {
  constructor(
    public code: EdBrowserErrorCode,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export const ED_ERROR_MESSAGES: Record<EdBrowserErrorCode, string> = {
  cors: 'Impossible de joindre École Directe depuis le navigateur. Activez votre extension anti-CORS pour api.ecoledirecte.com (uniquement), puis réessayez.',
  bad_credentials: 'Identifiants École Directe invalides.',
  token_expired: 'Session École Directe expirée : reconnectez-vous.',
  mfa_failed: 'Mauvaise réponse à la question de sécurité. Recommencez la connexion.',
  blocked: 'École Directe a refusé la connexion (trop de tentatives ou compte bloqué).',
  unexpected: "Réponse inattendue d'École Directe (l'API a peut-être changé).",
};

interface Envelope<T> {
  code: number;
  token?: string;
  message?: string;
  data?: T;
}

async function post<T>(
  path: string,
  payload: unknown,
  token?: string,
): Promise<{ body: Envelope<T>; token: string | undefined }> {
  const headers: Record<string, string> = {
    // Requête « simple » (pas de pré-vol) tant qu'aucun jeton n'est envoyé.
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (token) headers['X-Token'] = token;
  let res: Response;
  try {
    res = await fetch(`${ED_BASE_URL}${path}`, {
      method: 'POST',
      headers,
      body: formBody(payload),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    // Un refus CORS est indiscernable d'une panne réseau côté navigateur.
    throw new EdBrowserError('cors');
  }
  if (res.status === 403 || res.status === 429) throw new EdBrowserError('blocked');
  let body: Envelope<T>;
  try {
    body = (await res.json()) as Envelope<T>;
  } catch {
    throw new EdBrowserError('unexpected');
  }
  // L'API renouvelle le jeton à chaque réponse (en-tête x-token si exposé, sinon corps).
  return { body, token: res.headers.get('x-token') || body.token || token };
}

function assertOk(body: Envelope<unknown>): void {
  if (body.code === 200) return;
  if (body.code === 520 || body.code === 525 || body.code === 403) {
    throw new EdBrowserError('token_expired');
  }
  throw new EdBrowserError('unexpected');
}

export type EdLoginResult =
  { kind: 'ok'; token: string; account: EdAccount } | { kind: 'mfa'; token: string };

export async function edLogin(
  identifiant: string,
  password: string,
  fa: FaToken[] = [],
): Promise<EdLoginResult> {
  const { body, token } = await post<{ accounts?: RawEdAccount[] }>(
    edPaths.login(),
    loginPayload(identifiant, password, fa),
  );
  if (body.code === 250) {
    if (!token) throw new EdBrowserError('unexpected');
    return { kind: 'mfa', token };
  }
  if (body.code === 505 || body.code === 522) throw new EdBrowserError('bad_credentials');
  if (body.code === 74 || body.code === 535) throw new EdBrowserError('blocked');
  if (body.code !== 200) throw new EdBrowserError('unexpected');
  const raw = body.data?.accounts?.[0];
  if (!raw || !token) throw new EdBrowserError('unexpected');
  const account = toEdAccount(raw);
  return { kind: 'ok', token, account: { ...account, identifiant } };
}

export interface EdQcm {
  question: string;
  propositions: string[];
  rawPropositions: string[];
  token: string;
}

export async function edGetQcm(token: string): Promise<EdQcm> {
  const { body, token: next } = await post<{ question?: string; propositions?: string[] }>(
    edPaths.qcmGet(),
    {},
    token,
  );
  assertOk(body);
  const q = body.data;
  if (!q?.question || !Array.isArray(q.propositions)) throw new EdBrowserError('unexpected');
  return {
    question: b64decode(q.question),
    propositions: q.propositions.map(b64decode),
    rawPropositions: q.propositions,
    token: next ?? token,
  };
}

export async function edAnswerQcm(token: string, rawChoice: string): Promise<FaToken> {
  const { body } = await post<{ cn?: string; cv?: string }>(
    edPaths.qcmPost(),
    { choix: rawChoice },
    token,
  );
  if (body.code !== 200 || !body.data?.cn || !body.data.cv) throw new EdBrowserError('mfa_failed');
  return { cn: body.data.cn, cv: body.data.cv };
}

/** Devoirs (liste + détail des prochains jours) et notes d'un élève. */
export async function edFetchAll(
  token: string,
  studentId: number,
): Promise<{ homework: EdHomework[]; grades: EdGrade[]; token: string }> {
  const list = await post<Record<string, RawHomeworkItem[]>>(
    edPaths.homework(studentId),
    {},
    token,
  );
  assertOk(list.body);
  let current = list.token ?? token;
  const days = homeworkDays(list.body.data);
  const detailsByDate: Record<string, RawDayDetail['matieres']> = {};
  for (const [date] of days.slice(0, ED_MAX_DETAIL_DAYS)) {
    try {
      const detail = await post<RawDayDetail>(edPaths.homeworkDay(studentId, date), {}, current);
      if (detail.body.code === 200) detailsByDate[date] = detail.body.data?.matieres ?? [];
      current = detail.token ?? current;
    } catch {
      /* le détail est facultatif */
    }
  }
  const notes = await post<{ notes?: RawGrade[] }>(
    edPaths.grades(studentId),
    { anneeScolaire: '' },
    current,
  );
  assertOk(notes.body);
  return {
    homework: buildHomework(days, detailsByDate),
    grades: normalizeGrades(notes.body.data?.notes),
    token: notes.token ?? current,
  };
}
