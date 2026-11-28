import { Client, Invalid2FAKey, InvalidCredentials, Require2FA } from '@blockshub/blocksdirecte';
import corsfix, { CorsfixError } from 'corsfix';
import {
  buildHomework,
  ED_MAX_DETAIL_DAYS,
  homeworkDays,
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
import { api } from '../api';

/**
 * Client École Directe exécuté DANS LE NAVIGATEUR, basé sur la librairie BlocksDirecte
 * (https://github.com/BlocksHub/BlocksDirecte), qui parle le protocole de l'application mobile
 * (v=8.0.0, champs `cn`/`cv`, en-tête `2fa-token`).
 *
 * École Directe bloque les IP des Workers Cloudflare ; les appels partent donc de votre navigateur
 * (votre IP). L'API n'envoyant pas d'en-têtes CORS pour notre origine, ils passent par le SDK Corsfix
 * (palier gratuit, ED_PROXY=corsfix) ou par une extension anti-CORS. Le mot de passe École Directe ne
 * transite jamais par le serveur Panel : il va directement du navigateur à École Directe.
 */

const ED_ORIGIN = 'https://api.ecoledirecte.com';

// --- Transport ---------------------------------------------------------------------------------

let relayBase: string | undefined;
let useCorsfix = false;
let configLoaded: Promise<void> | null = null;

export function setEdTransport(t: { base?: string | null; corsfix?: boolean } = {}): void {
  relayBase = t.base ? t.base.replace(/\/+$/, '') : undefined;
  useCorsfix = Boolean(t.corsfix) && !t.base;
  configLoaded = Promise.resolve();
}

/** Lit une fois la configuration publique du serveur (/api/auth/config) : proxy Corsfix ou relais. */
export function loadEdConfig(): Promise<void> {
  configLoaded ??= api
    .get<{ edBase?: string | null; edProxy?: string | null }>('/api/auth/config')
    .then((c) => {
      relayBase = c.edBase ? c.edBase.replace(/\/+$/, '') : undefined;
      useCorsfix = c.edProxy === 'corsfix' && !c.edBase;
    })
    .catch(() => undefined);
  return configLoaded;
}

/**
 * La librairie appelle `fetch` en dur sur https://api.ecoledirecte.com. On intercepte UNIQUEMENT ces URLs
 * pour les router par Corsfix (SDK) ou par le relais ; tout le reste passe par le vrai `fetch`.
 */
let fetchPatched = false;

/** Pour les tests : force la ré-installation de l'interception au prochain appel. */
export function resetEdFetchPatch(): void {
  fetchPatched = false;
  client = null;
}

function installEdFetch(): void {
  if (fetchPatched) return;
  fetchPatched = true;
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(ED_ORIGIN) || (!useCorsfix && !relayBase)) return original(input, init);
    const go = (): Promise<Response> =>
      useCorsfix
        ? corsfix.fetch(url, init)
        : original(`${relayBase}${url.slice(`${ED_ORIGIN}/v3`.length)}`, init);
    let res = await go();
    // 502/503/504 : passerelle ou École Directe momentanément injoignable → un seul nouvel essai.
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      await new Promise((r) => setTimeout(r, 800));
      res = await go();
    }
    if (res.status >= 500) {
      const via = res.headers.get('x-corsfix-status');
      throw new EdBrowserError(
        'unavailable',
        `${ED_ERROR_MESSAGES.unavailable} (HTTP ${res.status}${via ? `, Corsfix : ${via}` : ''})`,
      );
    }
    return res;
  }) as typeof fetch;
}

/** La librairie utilise `Buffer` (Node) pour le base64 : mini-shim navigateur si absent. */
function installBuffer(): void {
  const g = globalThis as unknown as { Buffer?: unknown };
  if (g.Buffer) return;
  g.Buffer = {
    from(input: string, enc: 'base64' | 'utf-8') {
      return {
        toString(out: 'base64' | 'utf-8'): string {
          if (enc === 'base64' && out === 'utf-8') {
            const bin = atob(input);
            return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
          }
          const bytes = new TextEncoder().encode(input);
          return btoa(String.fromCharCode(...bytes));
        },
      };
    },
  };
}

// --- Erreurs -----------------------------------------------------------------------------------

export type EdBrowserErrorCode =
  | 'cors'
  | 'proxy'
  | 'unavailable'
  | 'bad_credentials'
  | 'token_expired'
  | 'mfa_failed'
  | 'blocked'
  | 'unexpected';

export class EdBrowserError extends Error {
  constructor(
    public code: EdBrowserErrorCode,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export const ED_ERROR_MESSAGES: Record<EdBrowserErrorCode, string> = {
  cors: 'Impossible de joindre École Directe depuis le navigateur. Activez votre extension anti-CORS pour api.ecoledirecte.com (uniquement), ou configurez ED_PROXY=corsfix côté serveur, puis réessayez.',
  proxy: 'Le proxy Corsfix a refusé la requête.',
  unavailable:
    'École Directe (ou le proxy) est momentanément indisponible. Réessayez dans un instant.',
  bad_credentials: 'Identifiants École Directe invalides.',
  token_expired: 'Session École Directe expirée : reconnectez-vous.',
  mfa_failed: 'Mauvaise réponse à la question de sécurité. Recommencez la connexion.',
  blocked: 'École Directe a refusé la connexion (trop de tentatives ou compte bloqué).',
  unexpected: "Réponse inattendue d'École Directe (l'API a peut-être changé).",
};

function corsfixMessage(err: CorsfixError): string {
  switch (err.code) {
    case 'free_tier_transfer_limit':
      return 'Limite gratuite Corsfix atteinte (10 Mo/mois pour ce domaine). Réessayez le mois prochain ou enregistrez le domaine chez Corsfix.';
    case 'free_tier_concurrency_limit':
      return 'Palier gratuit Corsfix : un seul utilisateur à la fois. Réessayez dans un instant.';
    case 'rate_limited':
      return 'Corsfix : trop de requêtes (60 par minute et par IP). Patientez une minute.';
    case 'domain_not_registered':
    case 'invalid_origin':
      return `Corsfix : domaine non autorisé (${err.code}).`;
    default:
      return `Corsfix : ${err.ifYouAreUser ?? err.message}`;
  }
}

/** Convertit toute erreur de la librairie / du réseau / du proxy en EdBrowserError. */
function toBrowserError(err: unknown): EdBrowserError {
  if (err instanceof EdBrowserError) return err;
  if (err instanceof CorsfixError) return new EdBrowserError('proxy', corsfixMessage(err));
  if (err instanceof InvalidCredentials) return new EdBrowserError('bad_credentials');
  if (err instanceof Invalid2FAKey) return new EdBrowserError('mfa_failed');
  // La librairie lève `Error("<status>: <texte> (Received '…')")` pour toute réponse HTTP non 2xx.
  const m = /^(\d{3}): /.exec(err instanceof Error ? err.message : '');
  if (m) {
    const status = Number(m[1]);
    if (status === 403 || status === 429) return new EdBrowserError('blocked');
    if (status >= 500) {
      return new EdBrowserError('unavailable', `${ED_ERROR_MESSAGES.unavailable} (HTTP ${status})`);
    }
    return new EdBrowserError('unexpected');
  }
  // `fetch` refusé par CORS = TypeError, indiscernable d'une panne réseau côté navigateur.
  if (err instanceof TypeError && /fetch|network|load failed/i.test(err.message)) {
    return new EdBrowserError('cors');
  }
  return new EdBrowserError('unexpected');
}

// --- Client BlocksDirecte (singleton : la librairie crée un minuteur par instance) ---------------

interface BlocksClient {
  auth: Client['auth'];
  homework: Client['homework'];
  marks: Client['marks'];
  restManager: { post: (...args: unknown[]) => Promise<{ code: number; token: string }> };
  credentials: { token?: string; accounts: unknown[]; selectedAccounts: number };
}

let client: BlocksClient | null = null;
/** Dernière réponse brute : la librairie masque le code d'erreur (520 = jeton expiré). */
let lastResponse: { code: number; token: string } | null = null;

function getClient(): BlocksClient {
  installBuffer();
  installEdFetch();
  if (!client) {
    const c = new Client() as unknown as BlocksClient;
    const rm = c.restManager;
    const original = rm.post.bind(rm);
    rm.post = async (...args) => {
      const res = await original(...args);
      lastResponse = { code: res.code, token: res.token };
      return res;
    };
    client = c;
  }
  return client;
}

/** Donne à la librairie un compte « élève » pour l'élève choisi (parents inclus) et le jeton courant. */
function selectStudent(c: BlocksClient, token: string, studentId: number): void {
  c.credentials.token = token;
  c.credentials.selectedAccounts = 0;
  c.credentials.accounts = [
    {
      id: studentId,
      typeCompte: 'E',
      modules: [{ code: 'CAHIER_DE_TEXTES' }, { code: 'NOTES' }],
    },
  ];
}

function peekLastResponse(): { code: number; token: string } | null {
  return lastResponse;
}

function assertSession(): void {
  const code = lastResponse?.code;
  if (code === 520 || code === 525 || code === 403) throw new EdBrowserError('token_expired');
}

// --- API publique du client navigateur -----------------------------------------------------------

export type EdLoginResult =
  { kind: 'ok'; token: string; account: EdAccount } | { kind: 'mfa'; token: string };

export async function edLogin(
  identifiant: string,
  password: string,
  fa: FaToken[] = [],
): Promise<EdLoginResult> {
  await loadEdConfig();
  const c = getClient();
  try {
    const res = await c.auth.loginUsername(identifiant, password, fa[0]?.cn, fa[0]?.cv);
    const raw = res.accounts?.[0] as unknown as RawEdAccount | undefined;
    if (!raw || !res.token) throw new EdBrowserError('unexpected');
    return { kind: 'ok', token: res.token, account: { ...toEdAccount(raw), identifiant } };
  } catch (err) {
    if (err instanceof Require2FA) {
      if (!err.token) throw new EdBrowserError('unexpected', 'En-tête 2fa-token illisible (CORS).');
      return { kind: 'mfa', token: err.token };
    }
    // Réponse « succès » sans comptes (codes d'erreur que la librairie ne distingue pas) → TypeError.
    if (err instanceof TypeError && /accounts|undefined/.test(err.message)) {
      throw new EdBrowserError('blocked');
    }
    throw toBrowserError(err);
  }
}

export interface EdQcm {
  question: string;
  propositions: string[];
  /** Valeurs à renvoyer pour répondre (la librairie attend le texte de la proposition). */
  rawPropositions: string[];
  token: string;
}

export async function edGetQcm(token: string): Promise<EdQcm> {
  await loadEdConfig();
  try {
    const q = await getClient().auth.get2FAQuestion(token);
    if (!q?.question || !Array.isArray(q.propositions)) throw new EdBrowserError('unexpected');
    return {
      question: q.question,
      propositions: q.propositions,
      rawPropositions: q.propositions,
      token,
    };
  } catch (err) {
    throw toBrowserError(err);
  }
}

export async function edAnswerQcm(token: string, choice: string): Promise<FaToken> {
  await loadEdConfig();
  try {
    const r = await getClient().auth.send2FAQuestion(choice, token);
    if (!r?.cn || !r.cv) throw new EdBrowserError('mfa_failed');
    return { cn: r.cn, cv: r.cv };
  } catch (err) {
    if (err instanceof Error && err.name === 'BadAnswer2FA') throw new EdBrowserError('mfa_failed');
    throw toBrowserError(err);
  }
}

const encodeB64 = (s: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

interface DecodedDay {
  matieres?: { aFaire?: { idDevoir?: number | string; contenu?: string } }[];
}

/** Devoirs (liste + détail des prochains jours) et notes d'un élève. */
export async function edFetchAll(
  token: string,
  studentId: number,
): Promise<{ homework: EdHomework[]; grades: EdGrade[]; token: string }> {
  await loadEdConfig();
  const c = getClient();
  selectStudent(c, token, studentId);
  lastResponse = null;
  try {
    const upcoming = (await c.homework.getUpcomingHomework()) as unknown as Record<
      string,
      RawHomeworkItem[]
    >;
    assertSession();
    const days = homeworkDays(upcoming);
    const detailsByDate: Record<string, RawDayDetail['matieres']> = {};
    for (const [date] of days.slice(0, ED_MAX_DETAIL_DAYS)) {
      try {
        // La librairie décode déjà le contenu : on le ré-encode pour réutiliser buildHomework (partagé).
        const detail = (await c.homework.getHomeworksForDate(date)) as unknown as DecodedDay;
        detailsByDate[date] = (detail?.matieres ?? []).map((m) => ({
          aFaire: m.aFaire
            ? { idDevoir: m.aFaire.idDevoir, contenu: encodeB64(m.aFaire.contenu ?? '') }
            : undefined,
        }));
      } catch {
        /* le détail est facultatif */
      }
    }
    const marks = (await c.marks.getMark()) as unknown as { notes?: RawGrade[] };
    assertSession();
    return {
      homework: buildHomework(days, detailsByDate),
      grades: normalizeGrades(marks?.notes),
      token: peekLastResponse()?.token || token,
    };
  } catch (err) {
    throw toBrowserError(err);
  }
}
