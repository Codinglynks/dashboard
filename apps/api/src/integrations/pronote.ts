/**
 * Client Pronote (intégration facultative), isolé et remplaçable en test.
 *
 * Le protocole de Pronote (chiffrement AES/RSA, numéros d'ordre, compression) est implémenté par la
 * bibliothèque pawnote (GPL-3.0, comme ce dépôt). Ce module n'expose que ce dont Panel a besoin :
 * connexion par identifiant et mot de passe (une seule fois, au rattachement), reconnexion par jeton
 * « application mobile » (le mot de passe n'est jamais conservé), et lectures / écritures de données.
 *
 * Une session Pronote est séquentielle (chaque requête porte un numéro d'ordre) : l'appelant garantit
 * qu'une seule requête est en cours par compte (verrou de services/pronote.ts).
 */
import type { PronoteQr } from '@panel/shared';
import * as pronote from 'pawnote';

export type PronoteErrorCode =
  | 'bad_credentials'
  | 'qr_refused'
  | 'double_auth'
  | 'account_disabled'
  | 'access_denied'
  | 'suspended_ip'
  | 'rate_limited'
  | 'session_expired'
  | 'unavailable'
  | 'host_not_allowed'
  | 'unexpected';

export class PronoteError extends Error {
  constructor(
    public code: PronoteErrorCode,
    public detail?: string,
  ) {
    super(code);
  }
}

/** Délai maximal d'une requête vers Pronote. */
const TIMEOUT_MS = 15_000;

type Fetcher = NonNullable<Parameters<typeof pronote.createSessionHandle>[0]>;

/** Hébergement des espaces Pronote par Index Éducation (`{code}.index-education.net`). */
const PRONOTE_DOMAIN = 'index-education.net';
let extraDomains: string[] = [];

/**
 * Domaines supplémentaires (`PRONOTE_ALLOWED_HOSTS`, séparés par des virgules) pour les établissements qui
 * hébergent eux-mêmes Pronote. Valeur de l'instance, relue à chaque requête.
 */
export function setPronoteAllowedHosts(value: string | undefined): void {
  extraDomains = (value ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^\*\./, '').replace(/\.$/, ''))
    .filter(Boolean);
}

/** Le serveur ne contacte que ces hôtes (et leurs sous-domaines) : jamais une adresse arbitraire. */
export function pronoteHostAllowed(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return [PRONOTE_DOMAIN, ...extraDomains].some((d) => host === d || host.endsWith(`.${d}`));
}

const MAX_REDIRECTS = 5;

/**
 * `fetch` limité aux espaces Pronote autorisés : chaque redirection est suivie à la main et vérifiée, une
 * adresse non HTTPS ou hors des domaines autorisés est refusée avant toute requête.
 */
export async function pronoteFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let current = new URL(url);
  const origin = current.origin;
  let options = init;
  for (let hops = 0; ; hops++) {
    if (current.protocol !== 'https:' || !pronoteHostAllowed(current.hostname))
      throw new PronoteError('host_not_allowed');
    // Les en-têtes de session ne quittent jamais l'espace d'origine, même vers un autre espace autorisé.
    if (current.origin !== origin) throw new PronoteError('unavailable', 'cross_origin_redirect');
    const res = await fetch(current.href, { ...options, redirect: 'manual' });
    const location = res.headers.get('location');
    if (init.redirect === 'manual' || res.status < 300 || res.status >= 400 || !location)
      return res;
    if (hops >= MAX_REDIRECTS) throw new PronoteError('unavailable', 'redirects');
    current = new URL(location, current);
    // Comme fetch : 303, ou 301/302 après un POST, devient un GET sans corps.
    if (
      res.status === 303 ||
      ((res.status === 301 || res.status === 302) && options.method === 'POST')
    )
      options = { ...options, method: 'GET', body: undefined };
  }
}

const pronoteFetcher: Fetcher = async (req) => {
  const headers = new Headers();
  if (req.headers) {
    const entries =
      req.headers instanceof Headers ? req.headers.entries() : Object.entries(req.headers);
    for (const [k, v] of entries) headers.set(k, String(v));
  }
  let res: Response;
  try {
    res = await pronoteFetch(req.url.href, {
      method: req.method ?? 'GET',
      headers,
      body: req.content,
      redirect: req.redirect ?? 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof PronoteError) throw err;
    throw new PronoteError('unavailable', 'network');
  }
  if (res.status === 403 || res.status === 429)
    throw new PronoteError('unavailable', `http_${res.status}`);
  if (res.status >= 500) throw new PronoteError('unavailable', `http_${res.status}`);
  return { status: res.status, content: await res.text(), headers: res.headers };
};

/** Traduit les erreurs de pawnote en codes stables (jamais de message brut vers le navigateur). */
export function toPronoteError(err: unknown): PronoteError {
  if (err instanceof PronoteError) return err;
  if (err instanceof pronote.BadCredentialsError) return new PronoteError('bad_credentials');
  if (err instanceof pronote.SecurityError) return new PronoteError('double_auth');
  if (err instanceof pronote.AccountDisabledError) return new PronoteError('account_disabled');
  if (err instanceof pronote.AccessDeniedError) return new PronoteError('access_denied');
  // Message de l'espace (fermé, maintenance…) : temporaire, ce n'est pas un refus des identifiants.
  if (err instanceof pronote.AuthenticateError)
    return new PronoteError('unavailable', 'authenticate');
  if (err instanceof pronote.SuspendedIPError) return new PronoteError('suspended_ip');
  if (err instanceof pronote.RateLimitedError) return new PronoteError('rate_limited');
  if (err instanceof pronote.SessionExpiredError) return new PronoteError('session_expired');
  if (err instanceof pronote.PageUnavailableError) return new PronoteError('unavailable', 'page');
  if (err instanceof pronote.BusyPageError) return new PronoteError('unavailable', 'busy');
  return new PronoteError('unexpected', err instanceof Error ? err.name : undefined);
}

export type PronoteKind = 'student' | 'parent';

const KIND: Record<PronoteKind, pronote.AccountKind> = {
  student: pronote.AccountKind.STUDENT,
  parent: pronote.AccountKind.PARENT,
};

/** Identifiants de reconnexion : jeton de l'« appareil » (application mobile), propre à `deviceUUID`. */
export interface PronoteCredentials {
  url: string;
  kind: PronoteKind;
  username: string;
  token: string;
  deviceUUID: string;
  navigatorIdentifier?: string;
}

export interface PronoteResource {
  id: string;
  name: string;
  className?: string;
  establishment: string;
}

export interface PronoteLogin {
  session: pronote.SessionHandle;
  credentials: PronoteCredentials;
  displayName: string;
  resources: PronoteResource[];
}

function resourcesOf(session: pronote.SessionHandle): PronoteResource[] {
  return session.user.resources.map((r) => ({
    id: r.id,
    name: r.name,
    className: r.className,
    establishment: r.establishmentName,
  }));
}

function loginResult(
  session: pronote.SessionHandle,
  refresh: pronote.RefreshInformation,
  kind: PronoteKind,
  deviceUUID: string,
): PronoteLogin {
  return {
    session,
    credentials: {
      url: refresh.url,
      kind,
      username: refresh.username,
      token: refresh.token,
      deviceUUID,
      navigatorIdentifier: refresh.navigatorIdentifier,
    },
    displayName: session.user.name,
    resources: resourcesOf(session),
  };
}

// --- Session enregistrée -----------------------------------------------------------------------------

/** Sérialise les objets de pawnote (dates et Map comprises) pour les enregistrer chiffrés. */
function encode(value: unknown): unknown {
  if (value instanceof Date) return { __date: value.getTime() };
  if (value instanceof Map) return { __map: [...value.entries()].map(([k, v]) => [k, encode(v)]) };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = encode(v);
    return out;
  }
  return value;
}

function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if (typeof v.__date === 'number') return new Date(v.__date);
    if (Array.isArray(v.__map))
      return new Map((v.__map as [unknown, unknown][]).map(([k, x]) => [k, decode(x)]));
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = decode(x);
    return out;
  }
  return value;
}

export interface SavedSession {
  information: unknown;
  instance: unknown;
  user: unknown;
  resourceId: string;
}

function saveSession(session: pronote.SessionHandle): SavedSession {
  return {
    information: encode(session.information),
    instance: encode(session.instance),
    user: encode(session.user),
    resourceId: session.userResource.id,
  };
}

function restoreSession(saved: SavedSession): pronote.SessionHandle {
  const session = pronote.createSessionHandle(pronoteFetcher);
  session.information = decode(saved.information) as pronote.SessionHandle['information'];
  session.instance = decode(saved.instance) as pronote.SessionHandle['instance'];
  session.user = decode(saved.user) as pronote.SessionHandle['user'];
  const resource = session.user.resources.find((r) => r.id === saved.resourceId);
  if (!resource) throw new PronoteError('session_expired');
  pronote.use(session, resource);
  return session;
}

// --- Client --------------------------------------------------------------------------------------------

/** Périodes d'un onglet (notes, vie scolaire) et période par défaut, pour la ressource choisie. */
export interface PronoteTabPeriods {
  periods: pronote.Period[];
  defaultPeriod?: pronote.Period;
}

export interface PronoteClient {
  loginPassword(input: {
    url: string;
    kind: PronoteKind;
    username: string;
    password: string;
    deviceUUID: string;
  }): Promise<PronoteLogin>;
  /** QR code de l'application mobile, déchiffré par le code de vérification. */
  loginQr(input: PronoteQr & { pin: string; deviceUUID: string }): Promise<PronoteLogin>;
  loginToken(credentials: PronoteCredentials): Promise<PronoteLogin>;
  restore(saved: SavedSession): pronote.SessionHandle;
  save(session: pronote.SessionHandle): SavedSession;
  useResource(session: pronote.SessionHandle, resourceId: string): void;

  tabPeriods(session: pronote.SessionHandle, tab: 'grades' | 'notebook'): PronoteTabPeriods;
  assignments(
    session: pronote.SessionHandle,
    start: Date,
    end: Date,
  ): Promise<pronote.Assignment[]>;
  setAssignmentDone(session: pronote.SessionHandle, id: string, done: boolean): Promise<void>;
  lessonContents(
    session: pronote.SessionHandle,
    start: Date,
    end: Date,
  ): Promise<pronote.Resource[]>;
  lessons(
    session: pronote.SessionHandle,
    start: Date,
    end: Date,
  ): Promise<pronote.TimetableClassLesson[]>;
  grades(session: pronote.SessionHandle, period: pronote.Period): Promise<pronote.GradesOverview>;
  notebook(session: pronote.SessionHandle, period: pronote.Period): Promise<pronote.Notebook>;
  discussions(session: pronote.SessionHandle): Promise<pronote.Discussions>;
  discussionMessages(
    session: pronote.SessionHandle,
    discussion: pronote.Discussion,
  ): Promise<pronote.DiscussionMessages>;
}

/** Appel de données : erreurs traduites (session expirée, Pronote indisponible…). */
async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw toPronoteError(err);
  }
}

const TABS = {
  grades: pronote.TabLocation.Grades,
  notebook: pronote.TabLocation.Notebook,
} as const;

export const pawnoteClient: PronoteClient = {
  async loginPassword(input) {
    const session = pronote.createSessionHandle(pronoteFetcher);
    return call(async () => {
      const refresh = await pronote.loginCredentials(session, {
        url: input.url,
        kind: KIND[input.kind],
        username: input.username,
        password: input.password,
        deviceUUID: input.deviceUUID,
      });
      return loginResult(session, refresh, input.kind, input.deviceUUID);
    });
  },
  async loginQr(input) {
    const session = pronote.createSessionHandle(pronoteFetcher);
    return call(async () => {
      const page = input.kind === 'parent' ? 'mobile.parent.html' : 'mobile.eleve.html';
      const refresh = await pronote.loginQrCode(session, {
        qr: { url: `${input.url}/${page}`, login: input.login, jeton: input.jeton },
        pin: input.pin,
        deviceUUID: input.deviceUUID,
      });
      return loginResult(session, refresh, input.kind, input.deviceUUID);
    }).catch((err: unknown) => {
      // Code de vérification faux ou QR code périmé (10 minutes) : Pronote ne les distingue pas.
      if (err instanceof PronoteError && err.code === 'bad_credentials')
        throw new PronoteError('qr_refused');
      throw err;
    });
  },
  async loginToken(c) {
    const session = pronote.createSessionHandle(pronoteFetcher);
    return call(async () => {
      const refresh = await pronote.loginToken(session, {
        url: c.url,
        kind: KIND[c.kind],
        username: c.username,
        token: c.token,
        deviceUUID: c.deviceUUID,
        navigatorIdentifier: c.navigatorIdentifier,
      });
      return loginResult(session, refresh, c.kind, c.deviceUUID);
    });
  },
  restore: restoreSession,
  save: saveSession,
  useResource(session, resourceId) {
    const resource = session.user.resources.find((r) => r.id === resourceId);
    if (!resource) throw new PronoteError('access_denied', 'resource');
    pronote.use(session, resource);
  },

  tabPeriods(session, tab) {
    const found = session.userResource.tabs.get(TABS[tab]);
    return { periods: found?.periods ?? [], defaultPeriod: found?.defaultPeriod };
  },
  assignments: (session, start, end) =>
    call(async () => {
      const range = schoolYearRange(session, start, end);
      return range ? pronote.assignmentsFromIntervals(session, range.start, range.end) : [];
    }),
  setAssignmentDone: (session, id, done) => call(() => pronote.assignmentStatus(session, id, done)),
  lessonContents: (session, start, end) =>
    call(async () => {
      const range = schoolYearRange(session, start, end);
      return range ? pronote.resourcesFromIntervals(session, range.start, range.end) : [];
    }),
  lessons: (session, start, end) =>
    call(async () => {
      const range = schoolYearRange(session, start, end);
      if (!range) return [];
      const timetable = await pronote.timetableFromIntervals(session, range.start, range.end);
      pronote.parseTimetable(session, timetable, { withCanceledClasses: true });
      return timetable.classes.filter((c): c is pronote.TimetableClassLesson => c.is === 'lesson');
    }),
  grades: (session, period) => call(() => pronote.gradesOverview(session, period)),
  notebook: (session, period) => call(() => pronote.notebook(session, period)),
  discussions: (session) => call(() => pronote.discussions(session)),
  discussionMessages: (session, discussion) =>
    call(() => pronote.discussionMessages(session, discussion, true)),
};

/**
 * Pronote compte en semaines depuis le premier lundi de l'année et pawnote ne borne pas : une fenêtre qui
 * déborde de l'année scolaire (rentrée, fin d'année) est ramenée à l'année. Vide : rien à demander.
 */
export function schoolYearRange(
  session: { instance: { firstDate: Date; lastDate: Date } },
  start: Date,
  end: Date,
): { start: Date; end: Date } | null {
  const from = start < session.instance.firstDate ? session.instance.firstDate : start;
  const to = end > session.instance.lastDate ? session.instance.lastDate : end;
  return from <= to ? { start: from, end: to } : null;
}

let client: PronoteClient = pawnoteClient;

export function getPronoteClient(): PronoteClient {
  return client;
}

/** Tests : remplace le client (aucune requête réseau réelle). */
export function setPronoteClient(next: PronoteClient | null): void {
  client = next ?? pawnoteClient;
}

export type PronoteSession = pronote.SessionHandle;
export type {
  Assignment as PronoteAssignment,
  Attachment as PronoteAttachment,
  Discussion as PronoteDiscussion,
  Discussions as PronoteDiscussions,
  DiscussionMessages as PronoteDiscussionMessages,
  GradesOverview as PronoteGradesOverview,
  GradeValue as PronoteGradeValue,
  Notebook as PronoteNotebook,
  Period as PronotePeriod,
  Resource as PronoteLessonResource,
  TimetableClassLesson as PronoteLesson,
} from 'pawnote';
