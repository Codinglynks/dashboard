import {
  b64decode,
  buildHomework,
  ED_API_VERSION,
  ED_BASE_URL,
  ED_MOBILE_API_VERSION,
  ED_MAX_DETAIL_DAYS,
  edContacts,
  edPaths,
  formBody,
  homeworkDays,
  loginPayload,
  normalizeGrades,
  normalizeTimetable,
  sendMessagePayload,
  toEdAccount,
  type EdTimetableEvent,
  type RawTimetableItem,
  type EdAccount,
  type EdMessageRecipients,
  type EdRecipientType,
  type EdProtocol,
  type EdGrade,
  type EdHomework,
  type FaToken,
  type RawDayDetail,
  type RawEdAccount,
  type RawGrade,
  type RawHomeworkItem,
} from '@panel/shared';
import { enforceEdLimits } from '../lib/ed-limits';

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
 * Transport vers École Directe. École Directe bloque les IP des Workers Cloudflare (HTTP 403) : le Worker
 * appelle donc un relais (deploy/ed-proxy) hébergé sur un VPS, défini par `ED_API_BASE`
 * (ex. https://relais.exemple.fr/v3), et lui présente la clé secrète `ED_RELAY_KEY` (en-tête x-relay-key).
 * Sans `ED_API_BASE`, appels directs (utile en test ou si l'IP du Worker n'est pas bloquée).
 */
export interface EdTransportConfig {
  apiBase?: string;
  relayKey?: string;
  /** Contenu d'un `.conf` WireGuard : le relais sort alors par ce serveur (voir deploy/ed-proxy/tunnel.mjs). */
  wireguardConf?: string;
  /** File d'attente obligatoire avec WireGuard (services/relay-queue.ts). */
  relayQueue?: DurableObjectNamespace;
  /** `web` (défaut, comme hacf-fr/ecoledirecte_api) ou `mobile` (comme BlocksHub/BlocksDirecte). */
  protocol?: string;
}

let relayBase: string | undefined;
let protocol: EdProtocol = 'web';
/** Clé du relais : envoyée UNIQUEMENT au relais configuré, jamais à École Directe. */
let relayKey: string | undefined;
/** `.conf` en base64 : envoyé UNIQUEMENT au relais, avec sa clé. */
let wireguard: string | undefined;
let relayQueue: DurableObjectNamespace | undefined;

/**
 * Normalise ED_API_BASE : accepte `relais.exemple.fr/v3` (schéma omis → https://), refuse `http://`
 * (les identifiants ne doivent jamais transiter en clair), retire les `/` finaux.
 */
export function normalizeEdBase(value: string | undefined): string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  if (/^http:\/\//i.test(v)) return undefined;
  const withScheme = /^https:\/\//i.test(v) ? v : `https://${v}`;
  try {
    return new URL(withScheme).toString().replace(/\/+$/, '');
  } catch {
    return undefined;
  }
}

export function getEdProtocol(): EdProtocol {
  return protocol;
}

export function configureEd(cfg: EdTransportConfig = {}): void {
  protocol = cfg.protocol?.trim().toLowerCase() === 'mobile' ? 'mobile' : 'web';
  relayBase = normalizeEdBase(cfg.apiBase);
  relayKey = relayBase ? cfg.relayKey?.trim() || undefined : undefined;
  const conf = relayKey ? cfg.wireguardConf?.trim() : undefined;
  wireguard = conf ? btoa(String.fromCharCode(...new TextEncoder().encode(conf))) : undefined;
  relayQueue = cfg.relayQueue;
}

/** Vrai si le serveur dispose d'un chemin vers École Directe qui n'est pas bloqué (relais configuré). */
export function edServerReachable(cfg: EdTransportConfig): boolean {
  return normalizeEdBase(cfg.apiBase) !== undefined;
}

/** URL effective d'un chemin École Directe (`/login.awp?v=…`), avec la version du protocole actif. */
function edUrl(path: string): string {
  const v = protocol === 'mobile' ? ED_MOBILE_API_VERSION : ED_API_VERSION;
  return `${relayBase ?? ED_BASE_URL}${path.replace(`v=${ED_API_VERSION}`, `v=${v}`)}`;
}

function applyRelayHeaders(headers: Record<string, string>): void {
  if (relayKey) headers['x-relay-key'] = relayKey;
  if (wireguard) headers['x-relay-wireguard'] = wireguard;
}

/**
 * Seul accès réseau à École Directe, compté dans les limites (lib/ed-limits.ts). Limite atteinte : 429 (`HttpError`) ;
 * appel impossible : `EdError`.
 */
async function edFetch(path: string, init: RequestInit): Promise<Response> {
  const url = edUrl(path);
  await enforceEdLimits();
  try {
    return await send(url, init);
  } catch (err) {
    throw err instanceof EdError ? err : new EdError('unavailable');
  }
}

/** `fetch` ; avec WireGuard, par la file d'attente et jamais hors du tunnel. */
async function send(url: string, init: RequestInit): Promise<Response> {
  if (!wireguard) return fetch(url, init);
  if (!relayQueue) throw new EdError('relay_down');
  const res = await relayQueue.get(relayQueue.idFromName('wireguard')).fetch(url, init);
  // Un relais pas encore mis à jour ignore le `.conf` et répond en direct.
  if (res.ok && res.headers.get('x-relay-tunnel') !== 'wireguard') {
    throw new EdError('relay_down', res.status);
  }
  return res;
}

const WEB_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const MOBILE_USER_AGENT =
  'BlocksDirecte/1.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148  EDMOBILE v8.0.0';

/** En-têtes propres au protocole : navigateur (web) ou application mobile. */
function protocolHeaders(): Record<string, string> {
  if (protocol === 'mobile') {
    return { 'Content-Type': 'x-www-form-urlencoded', 'User-Agent': MOBILE_USER_AGENT };
  }
  return {
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent': WEB_USER_AGENT,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'fr-FR,fr;q=0.9',
    Origin: 'https://www.ecoledirecte.com',
    Referer: 'https://www.ecoledirecte.com/',
  };
}

export type EdErrorCode =
  | 'bad_credentials'
  | 'token_expired'
  | 'unavailable'
  | 'relay_down'
  | 'blocked'
  | 'relay'
  | 'mfa_failed'
  | 'unexpected';

/** 521-524 : Cloudflare n'a pas pu joindre le relais (serveur éteint, refusé ou trop lent). */
function isRelayDown(status: number): boolean {
  return status >= 521 && status <= 524;
}

export class EdError extends Error {
  constructor(
    public code: EdErrorCode,
    public edCode?: number,
  ) {
    super(`ecoledirecte:${code}${edCode !== undefined ? `:${edCode}` : ''}`);
  }
}

export interface EdLoginSuccess {
  kind: 'ok';
  token: string;
  account: EdAccount;
}
/** Jetons à présenter pour les appels de double authentification (QCM). */
export interface EdMfaAuth {
  /** `x-token` (protocole web ; vide en mobile). */
  token: string;
  /** `2fa-token` renvoyé par l'API (obligatoire en mobile, envoyé aussi en web quand il existe). */
  twoFa?: string;
  gtkCookie: string;
}
export interface EdLoginMfa extends EdMfaAuth {
  kind: 'mfa';
}
export type EdLoginResult = EdLoginSuccess | EdLoginMfa;

export interface EdQcm {
  question: string;
  /** Propositions décodées (affichage). */
  propositions: string[];
  /** Propositions telles que renvoyées (base64), à retransmettre pour répondre. */
  rawPropositions: string[];
  /** Jetons à jour après la requête (ils tournent à chaque réponse). */
  auth: EdMfaAuth;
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
  opts: { token?: string; twoFa?: string; gtkCookie?: string } = {},
): Promise<{ body: EdEnvelope<T>; token: string | undefined; twoFaToken: string | undefined }> {
  const headers = protocolHeaders();
  if (opts.token) headers['X-Token'] = opts.token;
  // Protocole mobile : le jeton de double authentification voyage dans l'en-tête `2fa-token`.
  if (opts.twoFa) headers['2fa-token'] = opts.twoFa;
  applyRelayHeaders(headers);
  if (opts.gtkCookie) {
    // `gtkCookie` = en-tête Cookie complet issu de l'étape GTK (tous les cookies, comme un navigateur).
    headers.Cookie = opts.gtkCookie;
    const gtk = /(?:^|;\s*)GTK=([^;]+)/.exec(opts.gtkCookie)?.[1];
    if (gtk) headers['X-GTK'] = gtk;
  }
  const res = await edFetch(path, {
    method: 'POST',
    headers,
    body: formBody(payload),
  });
  // 401 d'un relais configuré : clé ED_RELAY_KEY absente ou incorrecte.
  if (res.status === 401 && relayBase) throw new EdError('relay', 401);
  if (res.status === 403 || res.status === 429) throw new EdError('blocked', res.status);
  if (isRelayDown(res.status)) throw new EdError('relay_down', res.status);
  if (res.status >= 500) throw new EdError('unavailable', res.status);
  let body: EdEnvelope<T>;
  try {
    body = (await res.json()) as EdEnvelope<T>;
  } catch {
    throw new EdError('unexpected', res.status);
  }
  // L'API renouvelle le jeton à chaque réponse (en-tête `x-token`).
  return {
    body,
    token: res.headers.get('x-token') ?? body.token ?? opts.token,
    twoFaToken: res.headers.get('2fa-token') ?? undefined,
  };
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
 * Étape GTK (protocole web, comme hacf-fr/ecoledirecte_api) : retourne l'en-tête `Cookie` complet formé de
 * TOUS les cookies reçus (`GTK` et le cookie d'accompagnement) ; `X-GTK` en est dérivé. Best effort :
 * en cas d'échec on continue sans (undefined). Ignoré par le protocole mobile.
 */
export async function fetchGtk(): Promise<string | undefined> {
  if (protocol === 'mobile') return undefined;
  const headers = protocolHeaders();
  delete headers['Content-Type'];
  applyRelayHeaders(headers);
  let res: Response;
  try {
    res = await edFetch(edPaths.gtk(), { headers });
  } catch (err) {
    if (!(err instanceof EdError)) throw err;
    return undefined;
  }
  const pairs = res.headers
    .getSetCookie()
    .map((line) => line.split(';')[0]?.trim() ?? '')
    .filter((kv) => kv.includes('='));
  return pairs.some((kv) => kv.startsWith('GTK=')) ? pairs.join('; ') : undefined;
}

/**
 * Connexion. Le mot de passe n'est transmis qu'à École Directe ; il n'est conservé (chiffré) que si
 * l'utilisateur l'a demandé au rattachement (voir `reloginEd`).
 * Retourne `mfa` quand l'API demande la double authentification (code 250) ; `token` est alors celui à
 * présenter pour les appels de QCM (x-token en protocole web, 2fa-token en protocole mobile).
 */
export async function edLogin(
  identifiant: string,
  password: string,
  opts: { fa?: FaToken[]; gtkCookie?: string } = {},
): Promise<EdLoginResult> {
  const gtkCookie = opts.gtkCookie ?? (await fetchGtk()) ?? '';
  const { body, token, twoFaToken } = await edPost<{ accounts?: RawEdAccount[] }>(
    edPaths.login(),
    loginPayload(identifiant, password, opts.fa, protocol),
    { gtkCookie },
  );
  if (body.code === 250) {
    if (protocol === 'mobile') {
      if (!twoFaToken) throw new EdError('unexpected', 250);
      return { kind: 'mfa', token: '', twoFa: twoFaToken, gtkCookie };
    }
    if (!token && !twoFaToken) throw new EdError('unexpected', 250);
    return { kind: 'mfa', token: token ?? '', twoFa: twoFaToken, gtkCookie };
  }
  if (body.code === 505 || body.code === 522) throw new EdError('bad_credentials', body.code);
  if (body.code === 74 || body.code === 535) throw new EdError('blocked', body.code);
  if (body.code !== 200) throw new EdError('unexpected', body.code);
  const raw = body.data?.accounts?.[0];
  if (!raw || !token) throw new EdError('unexpected', 200);
  return { kind: 'ok', token, account: toEdAccount(raw) };
}

/** En-têtes d'authentification du QCM : mobile = `2fa-token` seul ; web = `x-token` + `2fa-token` + cookies. */
const qcmAuth = (a: EdMfaAuth) =>
  protocol === 'mobile'
    ? { twoFa: a.twoFa }
    : { token: a.token || undefined, twoFa: a.twoFa, gtkCookie: a.gtkCookie };

/** Demande la question du QCM de double authentification. */
export async function edGetQcm(auth: EdMfaAuth): Promise<EdQcm> {
  const {
    body,
    token: next,
    twoFaToken,
  } = await edPost<{
    question?: string;
    propositions?: string[];
  }>(edPaths.qcmGet(), {}, qcmAuth(auth));
  assertOk(body);
  const q = body.data;
  if (!q?.question || !Array.isArray(q.propositions)) throw new EdError('unexpected', body.code);
  return {
    question: b64decode(q.question),
    propositions: q.propositions.map(b64decode),
    rawPropositions: q.propositions,
    auth: {
      token: protocol === 'mobile' ? '' : (next ?? auth.token),
      twoFa: twoFaToken ?? auth.twoFa,
      gtkCookie: auth.gtkCookie,
    },
  };
}

/** Soumet la réponse au QCM ; retourne les valeurs `cn`/`cv` à fournir ensuite au login. */
export async function edAnswerQcm(auth: EdMfaAuth, rawChoice: string): Promise<FaToken> {
  const { body } = await edPost<{ cn?: string; cv?: string }>(
    edPaths.qcmPost(),
    { choix: rawChoice },
    qcmAuth(auth),
  );
  if (body.code !== 200 || !body.data?.cn || !body.data.cv) {
    throw new EdError('mfa_failed', body.code);
  }
  return { cn: body.data.cn, cv: body.data.cv };
}

/** Emploi du temps d'un élève sur une période (dates AAAA-MM-JJ incluses). */
export async function edFetchTimetable(
  token: string,
  studentId: number,
  from: string,
  to: string,
  tz: string,
): Promise<{ events: EdTimetableEvent[]; token: string }> {
  const { body, token: next } = await edPost<RawTimetableItem[]>(
    edPaths.timetable(studentId),
    { dateDebut: from, dateFin: to, avecTrous: false },
    { token },
  );
  assertOk(body);
  return { events: normalizeTimetable(body.data ?? [], tz), token: next ?? token };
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

// --- Données pour l'interface (un appel École Directe par fonction, jamais d'URL libre) -----------------

/** Appel authentifié renvoyant `data` (filtré par l'appelant) et le jeton renouvelé. */
async function edAuthed<T>(
  path: string,
  token: string,
  payload: unknown = {},
  okCodes: number[] = [200],
): Promise<{ data: T | undefined; token: string }> {
  const { body, token: next } = await edPost<T>(path, payload, { token });
  if (!okCodes.includes(body.code)) assertOk(body);
  return { data: body.data, token: next ?? token };
}

/** Propriétaire de la messagerie : l'élève (compte élève) ou la famille (compte parent). */
export function edMessagesOwner(accountType: string, accountId: number, studentId: number): string {
  return accountType === 'E' ? `eleves/${studentId}` : `familles/${accountId}`;
}

export function edGetTimeline(token: string, studentId: number) {
  return edAuthed<unknown>(edPaths.timeline(studentId), token, { anneeScolaire: '' });
}

export function edGetGradesRaw(token: string, studentId: number, schoolYear = '') {
  return edAuthed<unknown>(edPaths.grades(studentId), token, { anneeScolaire: schoolYear });
}

export function edGetHomeworkList(token: string, studentId: number) {
  return edAuthed<unknown>(edPaths.homework(studentId), token);
}

export function edGetHomeworkDay(token: string, studentId: number, date: string) {
  return edAuthed<unknown>(edPaths.homeworkDay(studentId, date), token);
}

export function edSetHomeworkDone(
  token: string,
  studentId: number,
  done: number[],
  notDone: number[],
) {
  return edAuthed<unknown>(edPaths.homeworkPut(studentId), token, {
    idDevoirsEffectues: done,
    idDevoirsNonEffectues: notDone,
  });
}

export function edGetCourses(token: string, studentId: number, from: string, to: string) {
  return edAuthed<unknown>(edPaths.timetable(studentId), token, {
    dateDebut: from,
    dateFin: to,
    avecTrous: false,
  });
}

export function edGetMessages(
  token: string,
  owner: string,
  type: string,
  classeur: number,
  schoolYear: string,
) {
  return edAuthed<unknown>(edPaths.messages(owner, type, classeur), token, {
    anneeMessages: schoolYear,
  });
}

export function edGetMessage(
  token: string,
  owner: string,
  id: number,
  mode: string,
  schoolYear: string,
) {
  return edAuthed<unknown>(edPaths.message(owner, id, mode), token, { anneeMessages: schoolYear });
}

/** Actions de messagerie acceptées par `messages.awp?verbe=put` (liste fermée). */
export type EdMessageAction =
  | { action: 'marquerCommeNonLu'; ids: number[] }
  | { action: 'archiver'; ids: number[] }
  | { action: 'desarchiver'; ids: number[] }
  | { action: 'deplacer'; ids: number[]; idClasseur: number }
  | { action: 'supprimer'; ids: number[] };

export function edMessagesAction(
  token: string,
  owner: string,
  schoolYear: string,
  action: EdMessageAction,
) {
  // Formats observés sur l'API (repris d'Ecole Directe Plus) : déplacement avec des identifiants
  // « id:-1 », suppression depuis le dossier virtuel -5.
  const payload =
    action.action === 'deplacer'
      ? {
          action: 'deplacer',
          idClasseur: action.idClasseur,
          ids: action.ids.map((id) => `${id}:-1`),
        }
      : action.action === 'supprimer'
        ? { action: 'supprimer', ids: action.ids, anneeMessages: schoolYear, idDossier: -5 }
        : { action: action.action, ids: action.ids, anneeMessages: schoolYear };
  return edAuthed<unknown>(edPaths.messagesPut(owner), token, payload);
}

/** Contacts d'une catégorie ; liste vide si l'établissement n'autorise pas à lui écrire (code 403). */
export async function edGetContacts(token: string, type: EdRecipientType) {
  const r = await edAuthed<unknown>(edPaths.contacts(type), token, {}, [200, 403]);
  return { contacts: edContacts(r.data), token: r.token };
}

/** Envoi d'un message. Un refus (403 compris) n'est pas une session expirée. */
export async function edSendMessage(
  token: string,
  owner: string,
  schoolYear: string,
  message: { subject: string; body: string },
  recipients: EdMessageRecipients[],
): Promise<{ token: string }> {
  const { body, token: next } = await edPost(
    edPaths.messagesPost(owner),
    sendMessagePayload(message, recipients, schoolYear),
    { token },
  );
  if (body.code === 403) throw new EdError('unexpected', body.code);
  assertOk(body);
  return { token: next ?? token };
}

export function edCreateFolder(token: string, name: string) {
  return edAuthed<unknown>(edPaths.folderCreate(), token, { libelle: name });
}

export function edRenameFolder(token: string, id: number, name: string) {
  return edAuthed<unknown>(edPaths.folderRename(id), token, {
    id,
    type: 'classeur',
    icon: 'fa-folder',
    order: 1,
    libelle: name,
  });
}

export function edDeleteFolder(token: string, id: number) {
  return edAuthed<unknown>(edPaths.folderDelete(id), token);
}

export function edGetSchoolLife(token: string, studentId: number) {
  // 210 : aucun retard, absence ni sanction.
  return edAuthed<unknown>(edPaths.schoolLife(studentId), token, { anneeScolaire: '' }, [200, 210]);
}

export function edGetDocuments(token: string, accountType: string, schoolYear: string) {
  return edAuthed<unknown>(
    edPaths.documents(accountType === 'E' ? 'eleves' : 'famille', schoolYear),
    token,
  );
}

/**
 * Téléchargement d'un fichier (pièce jointe, document du cahier de texte, document administratif).
 * Retourne la réponse d'École Directe telle quelle pour qu'elle soit relayée en streaming.
 */
export async function edDownload(
  token: string,
  fileId: string,
  type: string,
  idDevoir?: number,
): Promise<Response> {
  const headers = protocolHeaders();
  headers['X-Token'] = token;
  applyRelayHeaders(headers);
  const res = await edFetch(edPaths.download(fileId, type, idDevoir), {
    method: 'POST',
    headers,
    body: formBody({ forceDownload: 0 }),
  });
  if (res.status === 401 && relayBase) throw new EdError('relay', 401);
  if (res.status === 403 || res.status === 429) throw new EdError('blocked', res.status);
  if (isRelayDown(res.status)) throw new EdError('relay_down', res.status);
  if (res.status >= 500) throw new EdError('unavailable', res.status);
  if (!res.ok || !res.body) throw new EdError('unexpected', res.status);
  // Une réponse JSON signale une erreur (jeton expiré…) au lieu du fichier.
  if ((res.headers.get('content-type') ?? '').includes('application/json')) {
    const body = (await res.json().catch(() => ({ code: 0 }))) as EdEnvelope;
    assertOk(body);
    throw new EdError('unexpected', body.code);
  }
  return res;
}
