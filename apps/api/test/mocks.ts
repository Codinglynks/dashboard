import { vi } from 'vitest';

export interface RecordedCall {
  url: URL;
  method: string;
  body: string;
  /** Corps brut, pour un contenu binaire (notification chiffrée). */
  bytes: Uint8Array;
  headers: Headers;
}

export type MockHandler = (
  call: RecordedCall,
) => Response | Promise<Response | undefined> | undefined;

/**
 * Remplace `fetch` global (utilisé par le Worker en test : même isolat) afin de simuler
 * Google, Gmail, Calendar et École Directe. Aucune requête réseau réelle n'est émise.
 */
export function installFetchMock(handler: MockHandler) {
  const calls: RecordedCall[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const req = new Request(input as RequestInfo, init);
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const bytes = new Uint8Array(hasBody ? await req.arrayBuffer() : []);
    const call: RecordedCall = {
      url: new URL(req.url),
      method: req.method,
      body: new TextDecoder().decode(bytes),
      bytes,
      headers: req.headers,
    };
    calls.push(call);
    const res = await handler(call);
    if (!res) throw new Error(`Appel réseau non simulé : ${call.method} ${call.url.toString()}`);
    return res;
  });
  return { calls, restore: () => spy.mockRestore() };
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function makeIdToken(claims: Record<string, unknown>): string {
  const payload = {
    iss: 'https://accounts.google.com',
    aud: 'test-client-id',
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims,
  };
  return `${b64url(JSON.stringify({ alg: 'RS256' }))}.${b64url(JSON.stringify(payload))}.sig`;
}

export const SCOPE = {
  calendarEvents: 'https://www.googleapis.com/auth/calendar.events',
  calendarReadonly: 'https://www.googleapis.com/auth/calendar.readonly',
  gmailReadonly: 'https://www.googleapis.com/auth/gmail.readonly',
  gmailSend: 'https://www.googleapis.com/auth/gmail.send',
  gmailModify: 'https://www.googleapis.com/auth/gmail.modify',
};

export interface GoogleMockState {
  /** Sujet renvoyé dans l'id_token. */
  sub: string;
  email: string;
  /** Scopes renvoyés par le endpoint token (simule un scope décoché). */
  grantedScope: string;
  refreshToken: string | null;
  /** Si défini, le refresh répond invalid_grant. */
  refreshError: string | null;
  accessTokenCounter: number;
  /** Audience de l'id_token (par défaut le client de test). */
  audience: string;
}

export function newGoogleState(over: Partial<GoogleMockState> = {}): GoogleMockState {
  return {
    sub: 'google-sub-1',
    email: 'alice@example.com',
    grantedScope: `openid email profile ${SCOPE.calendarEvents} ${SCOPE.calendarReadonly}`,
    refreshToken: 'refresh-token-secret-1',
    refreshError: null,
    accessTokenCounter: 0,
    audience: 'test-client-id',
    ...over,
  };
}

/** Handler de base pour les endpoints OAuth Google ; à composer avec d'autres handlers. */
export function googleOAuthHandler(state: GoogleMockState): MockHandler {
  return (call) => {
    if (call.url.origin === 'https://oauth2.googleapis.com' && call.url.pathname === '/token') {
      const p = new URLSearchParams(call.body);
      if (p.get('grant_type') === 'authorization_code') {
        if (!p.get('code_verifier')) return json({ error: 'invalid_request' }, 400);
        return json({
          access_token: `access-${++state.accessTokenCounter}`,
          expires_in: 3600,
          ...(state.refreshToken ? { refresh_token: state.refreshToken } : {}),
          scope: state.grantedScope,
          id_token: makeIdToken({
            sub: state.sub,
            email: state.email,
            email_verified: true,
            aud: state.audience,
          }),
        });
      }
      if (p.get('grant_type') === 'refresh_token') {
        if (state.refreshError) return json({ error: state.refreshError }, 400);
        return json({
          access_token: `access-${++state.accessTokenCounter}`,
          expires_in: 3600,
          scope: state.grantedScope,
        });
      }
    }
    if (call.url.origin === 'https://oauth2.googleapis.com' && call.url.pathname === '/revoke') {
      return json({});
    }
    return undefined;
  };
}

// --- École Directe -------------------------------------------------------------------------------

export interface EdMockState {
  identifiant: string;
  password: string;
  accountId: number;
  typeCompte: 'E' | '1';
  students: { id: number; prenom: string; nom: string }[];
  requireMfa: boolean;
  tokenValid: boolean;
  /** Codes renvoyés aux prochains envois de messages (ensuite 200 : accepté). */
  sendCodes: number[];
  /** Catégories de contacts refusées (code 403). */
  contactsForbidden: string[];
  homework: Record<string, { matiere: string; idDevoir: number; effectue: boolean }[]>;
  /** Mots de passe reçus par le faux serveur (pour vérifier qu'ils ne fuient pas). */
  received: string[];
  /** Protocole simulé : web (hacf-fr) ou mobile (BlocksDirecte). */
  protocol: 'web' | 'mobile';
  /** Requêtes de connexion reçues (en-têtes et charge utile), pour vérifier le protocole. */
  logins: { version: string | null; headers: Headers; payload: any }[];
  /** Appels de données reçus (chemin, paramètres, charge utile, jeton). */
  dataCalls: { path: string; search: string; payload: any; token: string | null }[];
  /** Emploi du temps (tous jours confondus) ; absent : deux cours le premier jour demandé. */
  courses?: Record<string, any>[];
  /** Périodes demandées à l'emploi du temps. */
  timetableCalls: { dateDebut: string; dateFin: string }[];
}

export function newEdState(over: Partial<EdMockState> = {}): EdMockState {
  return {
    identifiant: 'parent.dupont',
    password: 'Mot2Passe&Ed%1',
    accountId: 4242,
    typeCompte: 'E',
    students: [],
    requireMfa: false,
    tokenValid: true,
    sendCodes: [],
    contactsForbidden: [],
    homework: {
      '2099-12-01': [{ matiere: 'MATHEMATIQUES', idDevoir: 111, effectue: false }],
      '2099-12-02': [{ matiere: 'FRANCAIS', idDevoir: 222, effectue: false }],
    },
    received: [],
    protocol: 'web',
    logins: [],
    dataCalls: [],
    timetableCalls: [],
    ...over,
  };
}

const b64utf8 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

const edHeaders = { 'x-token': 'token-renewed' };

export function edHandler(state: EdMockState): MockHandler {
  return (call) => {
    if (call.url.origin !== 'https://api.ecoledirecte.com') return undefined;
    const path = call.url.pathname;
    const payload = (): any => {
      const raw = new URLSearchParams(call.body).get('data') ?? '{}';
      return JSON.parse(raw);
    };
    if (path === '/v3/login.awp' && call.url.searchParams.get('gtk') === '1') {
      const h = new Headers();
      h.append('Set-Cookie', 'GTK=gtk-value; Path=/; Secure; SameSite=Strict');
      h.append('Set-Cookie', 'a1b2c3=companion-value; Path=/; HttpOnly');
      return new Response('{}', { headers: h });
    }
    if (path === '/v3/login.awp') {
      const mobile = state.protocol === 'mobile';
      const version = call.url.searchParams.get('v');
      if (version !== (mobile ? '8.0.0' : '4.104.3'))
        return json({ code: 517, message: 'version invalide' });
      if (!mobile) {
        const cookie = call.headers.get('Cookie') ?? '';
        if (
          call.headers.get('X-GTK') !== 'gtk-value' ||
          !cookie.includes('GTK=gtk-value') ||
          !cookie.includes('a1b2c3=companion-value')
        ) {
          return json({ code: 403 });
        }
      }
      const p = payload();
      state.logins.push({ version, headers: call.headers, payload: p });
      const sentPassword = p.motdepasse as string;
      state.received.push(sentPassword);
      if (p.identifiant !== state.identifiant || sentPassword !== state.password) {
        return json({ code: 505, message: 'Identifiant et/ou mot de passe invalide !' });
      }
      const mfaOk = mobile
        ? p.cn === 'cn-ok' && p.cv === 'cv-ok'
        : Array.isArray(p.fa) && p.fa.some((f: any) => f.cn === 'cn-ok' && f.cv === 'cv-ok');
      if (state.requireMfa && !mfaOk) {
        // Web : x-token + 2fa-token ; mobile : 2fa-token seul (comme l'API réelle).
        return json(
          { code: 250, token: mobile ? '' : 'token-mfa' },
          200,
          mobile
            ? { '2fa-token': 'token-mfa' }
            : { 'x-token': 'token-mfa', '2fa-token': 'tfa-web' },
        );
      }
      const account: any = {
        id: state.accountId,
        identifiant: state.identifiant,
        typeCompte: state.typeCompte,
        prenom: 'Camille',
        nom: 'Dupont',
      };
      if (state.typeCompte === '1') account.profile = { eleves: state.students };
      // Une connexion réussie rend un jeton neuf, donc valable.
      state.tokenValid = true;
      return json({ code: 200, token: 'token-1', data: { accounts: [account] } }, 200, edHeaders);
    }
    if (path === '/v3/connexion/doubleauth.awp') {
      const tokenOk =
        state.protocol === 'mobile'
          ? call.headers.get('2fa-token') === 'token-mfa'
          : (call.headers.get('X-Token') === 'token-mfa' ||
              call.headers.get('X-Token') === 'token-renewed') &&
            call.headers.get('2fa-token') === 'tfa-web';
      if (!tokenOk) return json({ code: 520 });
      if (call.url.searchParams.get('verbe') === 'get') {
        return json({
          code: 200,
          data: {
            question: btoa('Quelle est la capitale de la France ?'),
            propositions: [btoa('Lyon'), btoa('Paris')],
          },
        });
      }
      return payload().choix === btoa('Paris')
        ? json({ code: 200, data: { cn: 'cn-ok', cv: 'cv-ok' } })
        : json({ code: 500, message: 'Mauvaise réponse' });
    }
    if (/\/v3\/E\/\d+\/emploidutemps\.awp$/i.test(path)) {
      if (!state.tokenValid) return json({ code: 520 });
      const p = payload();
      state.timetableCalls.push(p);
      if (state.courses)
        return json(
          {
            code: 200,
            data: state.courses.filter(
              (c) =>
                c.end_date.slice(0, 10) >= p.dateDebut && c.start_date.slice(0, 10) <= p.dateFin,
            ),
          },
          200,
          edHeaders,
        );
      return json(
        {
          code: 200,
          data: [
            {
              id: 1,
              start_date: `${p.dateDebut} 08:00`,
              end_date: `${p.dateDebut} 09:00`,
              matiere: 'MATHEMATIQUES',
              salle: 'B12',
              prof: 'M. DURAND',
              isAnnule: false,
            },
            {
              id: 2,
              start_date: `${p.dateDebut} 10:00`,
              end_date: `${p.dateDebut} 11:30`,
              matiere: 'HISTOIRE',
              salle: '',
              prof: 'Mme LEROY',
              isAnnule: true,
            },
          ],
        },
        200,
        edHeaders,
      );
    }
    if (/\/v3\/Eleves\/\d+\/cahierdetexte\.awp$/i.test(path)) {
      if (!state.tokenValid) return json({ code: 520 });
      return json({ code: 200, data: state.homework }, 200, edHeaders);
    }
    const detail = /\/v3\/Eleves\/\d+\/cahierdetexte\/(\d{4}-\d{2}-\d{2})\.awp$/i.exec(path);
    if (detail) {
      const day = state.homework[detail[1]!] ?? [];
      return json(
        {
          code: 200,
          data: {
            matieres: day.map((h) => ({
              matiere: h.matiere,
              aFaire: {
                idDevoir: h.idDevoir,
                contenu: b64utf8(`<p>Exercices ${h.idDevoir} &amp; révisions</p>`),
              },
            })),
          },
        },
        200,
        edHeaders,
      );
    }
    // --- Données de l'interface (endpoints /api/ecoledirecte/* du frontend) ---
    state.dataCalls.push({
      path,
      search: call.url.search,
      payload: call.body ? payload() : {},
      token: call.headers.get('X-Token'),
    });
    if (/\/v3\/eleves\/\d+\/timeline\.awp$/i.test(path)) {
      if (!state.tokenValid) return json({ code: 520 });
      return json(
        {
          code: 200,
          data: [
            {
              date: '2026-11-27',
              typeElement: 'Note',
              titre: 'Nouvelle évaluation',
              contenu: 'Mathématiques',
              secret: 'x',
            },
          ],
        },
        200,
        edHeaders,
      );
    }
    if (
      /\/v3\/Eleves\/\d+\/cahierdetexte\.awp$/i.test(path) &&
      call.url.searchParams.get('verbe') === 'put'
    ) {
      if (!state.tokenValid) return json({ code: 520 });
      return json({ code: 200, data: {} }, 200, edHeaders);
    }
    if (/\/v3\/(eleves|familles)\/\d+\/messages\.awp$/i.test(path)) {
      if (!state.tokenValid) return json({ code: 520 });
      if (call.url.searchParams.get('verbe') === 'put')
        return json({ code: 200, data: {} }, 200, edHeaders);
      if (call.url.searchParams.get('verbe') === 'post')
        return json({ code: state.sendCodes.shift() ?? 200, data: {} }, 200, edHeaders);
      return json(
        {
          code: 200,
          data: {
            classeurs: [{ id: 7, libelle: 'Profs', interne: true }],
            messages: {
              received: [
                {
                  id: 501,
                  subject: 'Sortie scolaire',
                  date: '2026-11-26 10:00:00',
                  read: false,
                  idClasseur: 0,
                  from: { name: 'M. Durand', role: 'P', email: 'secret@x' },
                  files: [],
                  to: [],
                },
              ],
              sent: [],
              archived: [],
              draft: [],
            },
            pagination: {},
          },
        },
        200,
        edHeaders,
      );
    }
    const msg = /\/v3\/(eleves|familles)\/\d+\/messages\/(\d+)\.awp$/i.exec(path);
    if (msg) {
      if (!state.tokenValid) return json({ code: 520 });
      return json(
        {
          code: 200,
          data: {
            id: Number(msg[2]),
            subject: 'Sortie scolaire',
            date: '2026-11-26 10:00:00',
            content: b64utf8('<p>Bonjour</p>'),
            files: [{ id: 9, libelle: 'autorisation.pdf', type: 'PIECE_JOINTE' }],
            from: { name: 'M. Durand' },
          },
        },
        200,
        edHeaders,
      );
    }
    const contacts = /\/v3\/messagerie\/contacts\/(professeurs|personnels)\.awp$/.exec(path);
    if (contacts) {
      if (!state.tokenValid) return json({ code: 520 });
      if (state.contactsForbidden.includes(contacts[1]!)) return json({ code: 403 });
      const list =
        contacts[1] === 'professeurs'
          ? [
              {
                id: 31,
                civilite: 'M.',
                nom: 'DURAND',
                prenom: 'P.',
                email: 'secret@x',
                classes: [{ id: 1, matiere: 'MATHEMATIQUES' }],
              },
              { id: 32, civilite: 'Mme', nom: 'ROY' },
            ]
          : [{ id: 31, civilite: 'Mme', nom: 'LEGRAND', fonction: { id: 2, libelle: 'CPE' } }];
      return json({ code: 200, data: { contacts: list } }, 200, edHeaders);
    }
    if (/\/v3\/messagerie\/classeurs?(\/\d+)?\.awp$/i.test(path)) {
      if (!state.tokenValid) return json({ code: 520 });
      return json({ code: 200, data: { id: 8, libelle: payload().libelle ?? '' } }, 200, edHeaders);
    }
    if (/\/v3\/eleves\/\d+\/viescolaire\.awp$/i.test(path)) {
      if (!state.tokenValid) return json({ code: 520 });
      return json(
        {
          code: 200,
          data: {
            absencesRetards: [
              {
                id: 1,
                typeElement: 'Retard',
                date: '2026-11-02',
                displayDate: 'lundi 2 novembre',
                libelle: '5 minutes',
                motif: 'Transport',
                justifie: true,
                par: 'Vie scolaire',
              },
            ],
            sanctionsEncouragements: [],
          },
        },
        200,
        edHeaders,
      );
    }
    if (/\/v3\/(eleves|famille)Documents\.awp$/i.test(path)) {
      if (!state.tokenValid) return json({ code: 520 });
      return json(
        {
          code: 200,
          data: {
            administratifs: [
              {
                id: 31,
                libelle: 'Certificat de scolarité',
                date: '2026-09-10',
                type: 'ADMINISTRATIF',
              },
            ],
            notes: [],
            viescolaire: [],
            entreprises: [],
            factures: [],
          },
        },
        200,
        edHeaders,
      );
    }
    if (path === '/v3/telechargement.awp') {
      if (!state.tokenValid) return json({ code: 520 });
      return new Response('%PDF-1.4 contenu', {
        headers: { 'Content-Type': 'application/pdf', 'x-token': 'token-dl' },
      });
    }
    if (/\/v3\/eleves\/\d+\/notes\.awp$/i.test(path)) {
      if (!state.tokenValid) return json({ code: 520 });
      return json(
        {
          code: 200,
          data: {
            notes: [
              {
                id: 1,
                devoir: 'DS 1',
                libelleMatiere: 'MATHEMATIQUES',
                date: '2026-11-20',
                valeur: '15,5',
                noteSur: '20',
                coef: '2',
                moyenneClasse: '12',
              },
              {
                id: 2,
                devoir: 'Dictée',
                libelleMatiere: 'FRANCAIS',
                date: '2026-11-22',
                valeur: '',
                noteSur: '20',
                coef: '1',
              },
              {
                id: 3,
                devoir: 'Oral',
                libelleMatiere: 'ANGLAIS',
                date: '2026-11-25',
                valeur: '17',
                noteSur: '20',
                coef: '1',
                moyenneClasse: '13',
              },
            ],
          },
        },
        200,
        edHeaders,
      );
    }
    return undefined;
  };
}

// --- Google Calendar -------------------------------------------------------------------------------

export interface CalendarMockState {
  busy: { start: string; end: string }[];
  /** Agenda simulé, événements supprimés compris (`status: 'cancelled'`). */
  events: any[];
  created: any[];
  deleted: string[];
  moved: { id: string; body: any }[];
  /**
   * Échec d'un appel : un statut HTTP refuse la requête ; `lost` l'exécute, mais la réponse n'arrive jamais.
   * `n` compte les appels de cette méthode depuis le début, à partir de 1.
   */
  fail: ((method: string, path: string, n: number) => number | 'lost' | undefined) | null;
  calls: string[];
}

export function newCalendarState(over: Partial<CalendarMockState> = {}): CalendarMockState {
  return {
    busy: [],
    events: [],
    created: [],
    deleted: [],
    moved: [],
    fail: null,
    calls: [],
    ...over,
  };
}

const CALENDAR = '/calendar/v3/calendars/primary/events';
const eventTime = (t: any): number => Date.parse(t?.dateTime ?? t?.date);

export function calendarHandler(state: CalendarMockState): MockHandler {
  const link = (id: string) => ({ id, htmlLink: `https://calendar.google.com/event?eid=${id}` });
  const answer = (call: RecordedCall): Response | undefined => {
    const p = call.url.pathname;
    const q = call.url.searchParams;
    const between = (e: any, min: number, max: number) =>
      e.status !== 'cancelled' &&
      (Number.isNaN(eventTime(e.start)) || (eventTime(e.end) > min && eventTime(e.start) < max));
    if (p === '/calendar/v3/freeBusy') {
      const body = JSON.parse(call.body);
      const min = Date.parse(body.timeMin);
      const max = Date.parse(body.timeMax);
      const busy = state.busy.filter((b) => Date.parse(b.end) > min && Date.parse(b.start) < max);
      return json({ calendars: { primary: { busy } } });
    }
    if (p === CALENDAR && call.method === 'GET') {
      const min = q.has('timeMin') ? Date.parse(q.get('timeMin')!) : -Infinity;
      const max = q.has('timeMax') ? Date.parse(q.get('timeMax')!) : Infinity;
      return json({
        items: state.events.filter(
          (e) =>
            between(e, min, max) &&
            q.getAll('privateExtendedProperty').every((property) => {
              const [key = '', value] = property.split('=');
              return e.extendedProperties?.private?.[key] === value;
            }),
        ),
      });
    }
    if (p === CALENDAR && call.method === 'POST') {
      const body = JSON.parse(call.body);
      const id = body.id ?? `evt-${state.created.length + 1}`;
      if (state.events.some((e) => e.id === id)) {
        return json({ error: { errors: [{ reason: 'duplicate' }] } }, 409);
      }
      state.created.push({ ...body, id });
      state.events.push({ status: 'confirmed', ...body, id });
      return json(link(id));
    }
    if (!p.startsWith(`${CALENDAR}/`)) return undefined;
    const id = decodeURIComponent(p.slice(CALENDAR.length + 1));
    const event = state.events.find((e) => e.id === id);
    if (call.method === 'GET') {
      return event ? json(event) : json({ error: { errors: [{ reason: 'notFound' }] } }, 404);
    }
    if (call.method === 'DELETE') {
      state.deleted.push(id);
      if (event) event.status = 'cancelled';
      return new Response(null, { status: 204 });
    }
    if (call.method === 'PATCH') {
      const body = JSON.parse(call.body);
      state.moved.push({ id, body });
      if (!event) return json({ error: { errors: [{ reason: 'notFound' }] } }, 404);
      Object.assign(event, body);
      return json(link(id));
    }
    return undefined;
  };
  return (call) => {
    if (call.url.origin !== 'https://www.googleapis.com') return undefined;
    if (!call.url.pathname.startsWith('/calendar/')) return undefined;
    if (!call.headers.get('Authorization')?.startsWith('Bearer ')) return json({ error: {} }, 401);
    state.calls.push(call.method);
    const n = state.calls.filter((m) => m === call.method).length;
    const failure = state.fail?.(call.method, call.url.pathname, n);
    if (typeof failure === 'number') return json({ error: {} }, failure);
    const response = answer(call);
    if (failure === 'lost') throw new TypeError('network connection lost');
    return response;
  };
}

/** Compose plusieurs handlers : le premier qui répond l'emporte. */
export function compose(...handlers: MockHandler[]): MockHandler {
  return async (call) => {
    for (const h of handlers) {
      const res = await h(call);
      if (res) return res;
    }
    return undefined;
  };
}

// --- Gmail ---------------------------------------------------------------------------------------

export interface MockMail {
  id: string;
  from: string;
  subject: string;
  date: number; // ms
  unread: boolean;
  body: string;
  /** Fil du mail (défaut : un fil par mail, `t-<id>`). */
  thread?: string;
  /** Libellés, en plus de UNREAD (défaut : boîte de réception). */
  labels?: string[];
  to?: string;
  html?: string;
  headers?: { name: string; value: string }[];
  files?: {
    name: string;
    content: string;
    mimeType?: string;
    contentId?: string;
  }[];
}

export interface GmailMockState {
  mails: MockMail[];
  labels: { id: string; name: string; type: string; labelListVisibility?: string }[];
  historyId: number;
  /** Événements d'historique à renvoyer à la prochaine requête history.list. */
  history: any[];
  historyExpired: boolean;
  sent: any[];
}

export function newGmailState(mails: MockMail[] = []): GmailMockState {
  return { mails, labels: [], historyId: 1000, history: [], historyExpired: false, sent: [] };
}

const b64u = (s: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** Nœud MIME de Gmail (réponse de messages.get / threads.get avec format=full). */
function mockPayload(mail: MockMail, withBody: boolean) {
  const data = (text: string) => ({ size: text.length, ...(withBody ? { data: b64u(text) } : {}) });
  return {
    partId: '',
    mimeType: 'multipart/mixed',
    filename: '',
    headers: [
      { name: 'From', value: mail.from },
      { name: 'Subject', value: mail.subject },
      { name: 'To', value: mail.to ?? 'moi@example.com' },
      { name: 'Message-ID', value: `<${mail.id}@mail.example>` },
      ...(mail.headers ?? []),
    ],
    parts: [
      { partId: '0', mimeType: 'text/plain', filename: '', body: data(mail.body) },
      ...(mail.html
        ? [{ partId: '1', mimeType: 'text/html', filename: '', body: data(mail.html) }]
        : []),
      ...(mail.files ?? []).map((f, i) => ({
        partId: String(i + 2),
        mimeType: f.mimeType ?? 'application/pdf',
        filename: f.name,
        headers: f.contentId ? [{ name: 'Content-ID', value: `<${f.contentId}>` }] : [],
        body: { size: f.content.length, attachmentId: `att-${i}` },
      })),
    ],
  };
}

export function gmailHandler(state: GmailMockState): MockHandler {
  const labels = (m: MockMail) => [...(m.labels ?? ['INBOX']), ...(m.unread ? ['UNREAD'] : [])];
  const thread = (m: MockMail) => m.thread ?? `t-${m.id}`;
  const missing = () => json({ error: { errors: [{ reason: 'notFound' }] } }, 404);
  const message = (m: MockMail, withBody: boolean) => ({
    id: m.id,
    threadId: thread(m),
    labelIds: labels(m),
    internalDate: String(m.date),
    snippet: m.body.slice(0, 200),
    payload: mockPayload(m, withBody),
  });
  const modify = (mails: MockMail[], body: string) => {
    const { addLabelIds: add, removeLabelIds: remove } = JSON.parse(body);
    for (const m of mails) {
      const next = [...labels(m).filter((l) => !remove.includes(l)), ...add];
      m.unread = next.includes('UNREAD');
      m.labels = [...new Set<string>(next)].filter((l) => l !== 'UNREAD');
    }
    return json({});
  };
  return (call) => {
    if (call.url.origin !== 'https://gmail.googleapis.com') return undefined;
    const p = call.url.pathname.replace('/gmail/v1/users/me', '');
    const query = call.url.searchParams;
    if (p === '/profile') return json({ historyId: String(state.historyId) });
    if (p === '/labels') return json({ labels: state.labels });
    if (p === '/labels/INBOX') {
      return json({
        messagesUnread: state.mails.filter((m) => m.unread && labels(m).includes('INBOX')).length,
      });
    }
    if (p === '/threads' && call.method === 'GET') {
      const label = query.get('labelIds');
      const match = (m: MockMail) =>
        (query.get('includeSpamTrash') === 'true' || !labels(m).includes('TRASH')) &&
        (label ? labels(m).includes(label) : !labels(m).some((l) => ['INBOX', 'SENT'].includes(l)));
      const ids = [...state.mails]
        .sort((a, b) => b.date - a.date)
        .filter(match)
        .map(thread);
      return json({
        threads: [...new Set(ids)].slice(0, Number(query.get('maxResults'))).map((id) => ({ id })),
      });
    }
    if (p === '/history') {
      if (state.historyExpired) return missing();
      return json({ history: state.history, historyId: String(state.historyId) });
    }
    if (p === '/messages/send') {
      state.sent.push(JSON.parse(call.body));
      return json({ id: 'sent-1' });
    }
    const t = /^\/threads\/([^/]+)(\/modify)?$/.exec(p);
    if (t) {
      const mails = state.mails.filter((x) => thread(x) === t[1]).sort((a, b) => a.date - b.date);
      if (!mails.length) return missing();
      if (t[2]) return modify(mails, call.body);
      // Avec le masque `fields` des métadonnées, Gmail ne renvoie pas les corps.
      return json({ id: t[1], messages: mails.map((m) => message(m, !query.get('fields'))) });
    }
    const m = /^\/messages\/([^/]+)(?:\/(modify)|\/attachments\/att-(\d+))?$/.exec(p);
    if (m) {
      const mail = state.mails.find((x) => x.id === m[1]);
      if (!mail) return missing();
      if (m[2]) return modify([mail], call.body);
      if (m[3]) {
        const file = mail.files![Number(m[3])]!;
        return json({ size: file.content.length, data: b64u(file.content) });
      }
      return json(message(mail, query.get('format') === 'full'));
    }
    return undefined;
  };
}
