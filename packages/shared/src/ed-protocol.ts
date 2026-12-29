/**
 * Protocole de l'API PRIVÉE École Directe (api.ecoledirecte.com, v3) — partie pure, sans I/O.
 * Partagée entre l'API (relais optionnel côté serveur) et le frontend (appels depuis le navigateur,
 * avec une extension anti-CORS), pour que les deux normalisent exactement les mêmes réponses.
 *
 * ⚠️ API non officielle : elle peut changer sans préavis. Référence : github.com/Scolup/docsdirecte
 */

import type { EdRecipientType, EdSkill, EdTimetableEvent } from './ecoledirecte';
import { removeBetween } from './text';
import { zonedToUtcMs } from './time';

export const ED_BASE_URL = 'https://api.ecoledirecte.com/v3';
/** Paramètre `v` exigé par l'API pour le protocole « web » (même valeur que hacf-fr/ecoledirecte_api). */
export const ED_API_VERSION = '4.104.3';
/** Version du protocole « mobile » (application EDMOBILE, comme BlocksHub/BlocksDirecte). */
export const ED_MOBILE_API_VERSION = '8.0.0';

export type EdProtocol = 'web' | 'mobile';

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
  /** Contrôle annoncé. */
  test: boolean;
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
  skills: EdSkill[];
}

export interface FaToken {
  cn: string;
  cv: string;
}

/** Chemins (relatifs à la base) des endpoints utilisés. */
export const edPaths = {
  gtk: () => `/login.awp?gtk=1&v=${ED_API_VERSION}`,
  login: () => `/login.awp?v=${ED_API_VERSION}`,
  qcmGet: () => `/connexion/doubleauth.awp?verbe=get&v=${ED_API_VERSION}`,
  qcmPost: () => `/connexion/doubleauth.awp?verbe=post&v=${ED_API_VERSION}`,
  homework: (studentId: number) =>
    `/Eleves/${studentId}/cahierdetexte.awp?verbe=get&v=${ED_API_VERSION}`,
  homeworkDay: (studentId: number, date: string) =>
    `/Eleves/${studentId}/cahierdetexte/${date}.awp?verbe=get&v=${ED_API_VERSION}`,
  grades: (studentId: number) => `/eleves/${studentId}/notes.awp?verbe=get&v=${ED_API_VERSION}`,
  timetable: (studentId: number) =>
    `/E/${studentId}/emploidutemps.awp?verbe=get&v=${ED_API_VERSION}`,
  homeworkPut: (studentId: number) =>
    `/Eleves/${studentId}/cahierdetexte.awp?verbe=put&v=${ED_API_VERSION}`,
  timeline: (studentId: number) =>
    `/eleves/${studentId}/timeline.awp?verbe=get&v=${ED_API_VERSION}`,
  schoolLife: (studentId: number) =>
    `/eleves/${studentId}/viescolaire.awp?verbe=get&v=${ED_API_VERSION}`,
  /** `owner` : `eleves/{id}` (compte élève) ou `familles/{id}` (compte parent). */
  messages: (owner: string, type: string, classeur: number) =>
    `/${owner}/messages.awp?force=false&typeRecuperation=${encodeURIComponent(type)}&idClasseur=${classeur}&orderBy=date&order=desc&query=&onlyRead=&getAll=1&verbe=get&v=${ED_API_VERSION}`,
  message: (owner: string, id: number, mode: string) =>
    `/${owner}/messages/${id}.awp?verbe=get&mode=${encodeURIComponent(mode)}&v=${ED_API_VERSION}`,
  messagesPut: (owner: string) => `/${owner}/messages.awp?verbe=put&v=${ED_API_VERSION}`,
  messagesPost: (owner: string) => `/${owner}/messages.awp?verbe=post&v=${ED_API_VERSION}`,
  contacts: (type: EdRecipientType) =>
    `/messagerie/contacts/${type === 'P' ? 'professeurs' : 'personnels'}.awp?verbe=get&v=${ED_API_VERSION}`,
  folderCreate: () => `/messagerie/classeurs.awp?verbe=post&v=${ED_API_VERSION}`,
  folderRename: (id: number) => `/messagerie/classeur/${id}.awp?verbe=put&v=${ED_API_VERSION}`,
  folderDelete: (id: number) => `/messagerie/classeur/${id}.awp?verbe=delete&v=${ED_API_VERSION}`,
  /** `kind` : `eleves` (compte élève) ou `famille` (compte parent). */
  documents: (kind: string, year: string) =>
    `/${kind}Documents.awp?archive=${encodeURIComponent(year)}&verbe=get&v=${ED_API_VERSION}`,
  download: (fileId: string, type: string, idDevoir?: number) =>
    `/telechargement.awp?verbe=get&fichierId=${encodeURIComponent(fileId)}&leTypeDeFichier=${encodeURIComponent(type)}${idDevoir ? `&idDevoir=${idDevoir}` : ''}&v=${ED_API_VERSION}`,
};

/** Cours brut de l'emploi du temps (champs tels que renvoyés par l'API ; certains peuvent être absents). */
export interface RawTimetableItem {
  id?: number | string;
  start_date?: string;
  end_date?: string;
  matiere?: string;
  prof?: string;
  salle?: string;
  isAnnule?: boolean;
  isModifie?: boolean;
}

/**
 * Normalise l'emploi du temps : `start_date` / `end_date` sont de la forme « AAAA-MM-JJ HH:MM » (heure locale
 * de l'établissement, fuseau `tz`). Les cours sans horaire exploitable sont ignorés.
 */
export function normalizeTimetable(raw: RawTimetableItem[], tz: string): EdTimetableEvent[] {
  const out: EdTimetableEvent[] = [];
  raw.forEach((item, index) => {
    const start = parseEdDateTime(item.start_date, tz);
    const end = parseEdDateTime(item.end_date, tz);
    if (!start || !end || end <= start) return;
    out.push({
      id: String(item.id ?? `${start}-${index}`),
      start,
      end,
      subject: item.matiere?.trim() || 'Cours',
      room: item.salle?.trim() || null,
      teacher: item.prof?.trim() || null,
      cancelled: item.isAnnule === true,
      modified: item.isModifie === true,
    });
  });
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** « AAAA-MM-JJ HH:MM » (heure locale de l'établissement) en ISO UTC. */
export function parseEdDateTime(value: string | undefined, tz: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(value ?? '');
  if (!m) return null;
  const ms = zonedToUtcMs(m[1]!, m[2]!, tz);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * Message de connexion. Mot de passe BRUT : l'encodage URL est fait UNE seule fois, sur le corps du
 * formulaire (formBody). L'encoder aussi ici le déformerait (`&`, `%`, `+`, accents…).
 *  - `web`    (hacf-fr/ecoledirecte_api) : après le QCM, `cn`, `cv`, `uuid` et `fa:[{cn,cv}]` ;
 *  - `mobile` (BlocksHub/BlocksDirecte)   : après le QCM, seulement `cn` et `cv`.
 */
export function loginPayload(
  identifiant: string,
  password: string,
  fa: FaToken[] = [],
  style: EdProtocol = 'web',
) {
  const base = { identifiant, motdepasse: password, isReLogin: false };
  const first = fa[0];
  if (!first) return style === 'mobile' ? { ...base, uuid: '' } : base;
  return style === 'mobile'
    ? { ...base, cn: first.cn, cv: first.cv, uuid: '' }
    : { ...base, cn: first.cn, cv: first.cv, uuid: '', fa: [{ cn: first.cn, cv: first.cv }] };
}

/** Corps `application/x-www-form-urlencoded` attendu par l'API : `data=<json encodé>`. */
export function formBody(payload: unknown): string {
  return `data=${encodeURIComponent(JSON.stringify(payload))}`;
}

/** Texte saisi → HTML en base64 (UTF-8), format du contenu des messages. */
export function encodeMessageBody(body: string): string {
  const html = body
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .split(/\r?\n/)
    .map((line) => `<p>${line || '&nbsp;'}</p>`)
    .join('');
  let binary = '';
  for (const byte of new TextEncoder().encode(html)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export interface EdMessageRecipients {
  type: EdRecipientType;
  /** Contacts tels que renvoyés par École Directe. */
  contacts: Record<string, unknown>[];
}

/**
 * Corps de `messages.awp?verbe=post`. Format non documenté, à vérifier sur un compte réel : c'est le seul
 * endroit à corriger si École Directe refuse les envois.
 */
export function sendMessagePayload(
  message: { subject: string; body: string },
  recipients: EdMessageRecipients[],
  schoolYear: string,
) {
  return {
    message: {
      groupesDestinataires: recipients
        .filter((g) => g.contacts.length > 0)
        .map((g) => ({
          destinataires: g.contacts.map((c) => ({
            ...c,
            type: g.type,
            to_cc_cci: 'to',
            isSelected: true,
          })),
          selection: { type: g.type },
        })),
      subject: message.subject,
      content: encodeMessageBody(message.body),
      files: [],
      brouillon: false,
    },
    anneeMessages: schoolYear,
  };
}

export function b64decode(s: string): string {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
  } catch {
    return s;
  }
}

const HTML_ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

export function stripHtml(html: string): string {
  const text = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n');
  return removeBetween(text, '<', '>')
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, (entity) => HTML_ENTITIES[entity] ?? entity)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface RawEdAccount {
  id: number;
  identifiant?: string;
  typeCompte?: string;
  prenom?: string;
  nom?: string;
  profile?: {
    eleves?: { id: number; prenom?: string; nom?: string; classe?: { libelle?: string } }[];
  };
}

export function toEdAccount(raw: RawEdAccount): EdAccount {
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

export interface RawHomeworkItem {
  matiere?: string;
  codeMatiere?: string;
  idDevoir?: number | string;
  effectue?: boolean;
  aFaire?: boolean;
  interrogation?: boolean;
}

export interface RawDayDetail {
  matieres?: {
    matiere?: string;
    codeMatiere?: string;
    aFaire?: { idDevoir?: number | string; contenu?: string; effectue?: boolean };
  }[];
}

/** Liste triée par date des devoirs annoncés (réponse de cahierdetexte.awp). */
export function homeworkDays(data: Record<string, RawHomeworkItem[]> | undefined) {
  return Object.entries(data ?? {}).sort(([a], [b]) => a.localeCompare(b));
}

/** Combine la liste et le détail (texte) éventuel de chaque jour en devoirs normalisés. */
export function buildHomework(
  days: [string, RawHomeworkItem[]][],
  detailsByDate: Record<string, RawDayDetail['matieres']>,
): EdHomework[] {
  const homework: EdHomework[] = [];
  for (const [date, items] of days) {
    const details = detailsByDate[date] ?? [];
    for (const item of items) {
      if (item.aFaire === false) continue;
      const id = String(item.idDevoir ?? `${item.codeMatiere ?? 'x'}-${date}`);
      const match = details.find((m) => String(m.aFaire?.idDevoir ?? '') === id);
      homework.push({
        id,
        subject: item.matiere ?? 'Devoir',
        dueDate: date,
        done: item.effectue === true,
        test: item.interrogation === true,
        content: match?.aFaire?.contenu
          ? stripHtml(b64decode(match.aFaire.contenu)).slice(0, 1500)
          : '',
      });
    }
  }
  return homework;
}

export interface RawGrade {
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
  elementsProgramme?: unknown[];
}

interface RawSkill {
  idElemProg?: number | string;
  idCompetence?: number | string;
  libelleCompetence?: string;
  valeur?: string | number;
}

/** Compétences d'une évaluation ; niveau 1 à 4, sinon `null` (non évaluée). */
function skillsOf(raw: unknown[] | undefined): EdSkill[] {
  return (raw ?? []).map((s, i) => {
    const skill = (s ?? {}) as RawSkill;
    const level = parseInt(String(skill.valeur ?? ''), 10);
    return {
      id: String(skill.idElemProg ?? skill.idCompetence ?? i),
      name: skill.libelleCompetence ?? '',
      level: level >= 1 && level <= 4 ? level : null,
    };
  });
}

export function normalizeGrades(notes: RawGrade[] | undefined): EdGrade[] {
  return (notes ?? []).flatMap((n, i) => {
    const skills = skillsOf(n.elementsProgramme);
    // Une note sans valeur est ignorée, sauf une évaluation de compétence : sa valeur est vide, mais elle
    // porte ses compétences (niveaux), qui s'affichent en pastilles dans la grille des notes.
    if ((n.valeur === undefined || n.valeur === '') && skills.length === 0) return [];
    return [
      {
        id: String(n.id ?? `${n.codeMatiere ?? 'x'}-${n.date ?? i}-${n.devoir ?? ''}`),
        subject: n.libelleMatiere ?? 'Matière',
        title: n.devoir ?? '',
        date: n.date ?? '',
        value: n.valeur ?? '',
        outOf: n.noteSur ?? '20',
        coef: n.coef ?? '1',
        classAverage: n.moyenneClasse ?? '',
        skills,
      },
    ];
  });
}

/** Nombre de prochains jours dont on charge le détail (texte) : limite les requêtes. */
export const ED_MAX_DETAIL_DAYS = 3;
