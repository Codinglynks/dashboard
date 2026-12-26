/**
 * Couche de données unique de l'interface reprise d'Ecole Directe Plus (EDP).
 *
 * EDP appelait api.ecoledirecte.com depuis le navigateur. Ici, TOUTES les données École Directe passent
 * par notre backend (`/api/ecoledirecte/*`, même origine) : le jeton École Directe reste côté serveur.
 * Ce module est le seul à connaître ces endpoints ; il renvoie aux composants d'EDP les objets au format
 * de l'API École Directe qu'ils attendent (même logique que adapter.ts pour les notes).
 *
 * Pronote (facultatif) expose les mêmes endpoints, au même format, sous `/api/pronote/*` : quand le compte
 * n'a que Pronote, `setSchoolSource('pronote')` y dirige toutes les lectures et écritures.
 */
import type {
  DerivedTaskInput,
  EdGradeInfo,
  EdRecipient,
  EdSendMessageInput,
  EdStatus,
  GradeGoal,
  GradeGoalKey,
  PronoteStatus,
  Task,
} from '@panel/shared';
import { api, ApiError, isOfflineError, isSavedResponse } from '../api';
import {
  applyToHomeworkDay,
  applyToHomeworkList,
  queueHomeworkDone,
  setOutboxSchool,
} from './outbox';

export type Raw = Record<string, unknown>;

export type EdMessageFolderType = 'received' | 'sent' | 'archived' | 'draft';

export interface EdRawGradesResponse {
  periodes: Raw[];
  notes: Raw[];
  parametrage: Raw;
}

export interface EdRawMessages {
  classeurs: { id: number; libelle: string }[];
  messages: Record<EdMessageFolderType, Raw[]>;
}

/** Codes d'erreur à traiter par l'interface (reconnexion, rattachement, choix de l'élève). */
export function isReauthError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.code === 'reauth_required';
}

export function isNotLinkedError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 404 &&
    (err.code === 'ed_not_linked' || err.code === 'pronote_not_linked')
  );
}

/** Source des données scolaires : École Directe (par défaut) ou Pronote. */
export type SchoolSource = 'ecoledirecte' | 'pronote';

const BASES: Record<SchoolSource, string> = {
  ecoledirecte: '/api/ecoledirecte',
  pronote: '/api/pronote',
};

let source: SchoolSource = 'ecoledirecte';
let ED = BASES.ecoledirecte;

export function setSchoolSource(next: SchoolSource): void {
  source = next;
  ED = BASES[next];
  setOutboxSchool(next);
}

export function schoolSource(): SchoolSource {
  return source;
}

export const SCHOOL_NAMES: Record<SchoolSource, string> = {
  ecoledirecte: 'École Directe',
  pronote: 'Pronote',
};

/** Envoi direct (sans file d'attente), utilisé aussi pour vider la file au retour de la connexion. */
/** `to` : source visée (la file hors ligne envoie à la source de ses devoirs, même si l'affichage a changé). */
/** Par envois de 20 devoirs au plus (limite de l'API Pronote, un appel à Pronote par devoir). */
const HOMEWORK_DONE_BATCH = 20;

export async function sendHomeworkDone(
  done: number[],
  notDone: number[],
  to: SchoolSource = source,
) {
  const changes = [
    ...done.map((id) => [id, true] as const),
    ...notDone.map((id) => [id, false] as const),
  ];
  for (let i = 0; i < changes.length; i += HOMEWORK_DONE_BATCH) {
    const batch = changes.slice(i, i + HOMEWORK_DONE_BATCH);
    await api.put<{ ok: true }>(`${BASES[to]}/homework/done`, {
      done: batch.filter(([, d]) => d).map(([id]) => id),
      notDone: batch.filter(([, d]) => !d).map(([id]) => id),
    });
  }
  return { ok: true } as const;
}

function qs(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) search.set(k, String(v));
  const s = search.toString();
  return s ? `?${s}` : '';
}

/** Date locale AAAA-MM-JJ (comme getLocalISODate d'EDP). */
export function localIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const edData = {
  status: () => api.get<EdStatus>(`${BASES.ecoledirecte}/status`),
  pronoteStatus: () => api.get<PronoteStatus>(`${BASES.pronote}/status`),
  selectStudent: (studentId: number) => api.put<{ ok: true }>(`${ED}/student`, { studentId }),
  sync: () => api.post<{ ok: true; homework: number; grades: number }>(`${ED}/sync`),

  timeline: async () => (await api.get<{ timeline: Raw[] }>(`${ED}/timeline`)).timeline,

  /** Notes en direct (périodes réelles). */
  grades: (year = '') => api.get<EdRawGradesResponse>(`${ED}/notes${qs({ year })}`),
  /** Notes enregistrées par la synchronisation (repli quand École Directe est injoignable). */
  storedGrades: async () => (await api.get<{ grades: EdGradeInfo[] }>(`${ED}/grades`)).grades,

  /** Objectifs de moyenne d'un élève (enregistrés par le panel, jamais envoyés à École Directe). */
  gradeGoals: async (studentId: number) =>
    (await api.get<{ goals: GradeGoal[] }>(`${ED}/goals/${studentId}`)).goals,
  saveGradeGoal: (studentId: number, goal: GradeGoal) =>
    api.put<{ ok: true }>(`${ED}/goals/${studentId}`, goal),
  deleteGradeGoal: (studentId: number, { period, subject }: GradeGoalKey) =>
    api.del<{ ok: true }>(`${ED}/goals/${studentId}${qs({ period, subject })}`),

  // Les devoirs cochés hors ligne (outbox.ts) restent cochés tant qu'ils n'ont pas été envoyés.
  homeworkList: async () => {
    const list = await api.get<{ days: Record<string, Raw[]>; complete?: boolean }>(
      `${ED}/homework`,
    );
    return {
      days: applyToHomeworkList(list.days),
      /** Liste à jour et complète (Pronote : évaluations lues) : un contrôle absent a bien disparu. */
      sure: !isSavedResponse(list) && list.complete !== false,
    };
  },
  homeworkDay: async (date: Date | string) => {
    const day = await api.get<{ date: string; matieres: Raw[] }>(
      `${ED}/homework/${typeof date === 'string' ? date : localIsoDate(date)}`,
    );
    return { ...day, matieres: applyToHomeworkDay(day.matieres) };
  },
  /** Hors ligne, le changement est gardé et envoyé au retour de la connexion. */
  setHomeworkDone: async (done: number[], notDone: number[]) => {
    try {
      return await sendHomeworkDone(done, notDone);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      queueHomeworkDone(done, notDone);
      return { ok: true } as const;
    }
  },
  /** Tâche dérivée d'un devoir (créée au besoin), pour le planifier dans Google Calendar. */
  derivedTask: async (homeworkId: number, body: DerivedTaskInput) =>
    (await api.post<{ task: Task }>(`${ED}/homework/${homeworkId}/task`, body)).task,

  courses: async (start: Date, end: Date) =>
    (
      await api.get<{ courses: Raw[] }>(
        `${ED}/timetable/courses${qs({ start: localIsoDate(start), end: localIsoDate(end) })}`,
      )
    ).courses,

  messages: (folder: EdMessageFolderType, classeur = 0) =>
    api.get<EdRawMessages>(`${ED}/messages${qs({ folder, classeur })}`),
  message: (id: number, mode: 'destinataire' | 'expediteur') =>
    api.get<Raw>(`${ED}/messages/${id}${qs({ mode })}`),
  markUnread: (ids: number[]) => api.post<{ ok: true }>(`${ED}/messages/unread`, { ids }),
  archive: (ids: number[]) => api.post<{ ok: true }>(`${ED}/messages/archive`, { ids }),
  unarchive: (ids: number[]) => api.post<{ ok: true }>(`${ED}/messages/unarchive`, { ids }),
  deleteMessages: (ids: number[]) => api.post<{ ok: true }>(`${ED}/messages/delete`, { ids }),
  moveMessages: (ids: number[], folderId: number) =>
    api.post<{ ok: true }>(`${ED}/messages/move`, { ids, folderId }),

  recipients: async () =>
    (await api.get<{ recipients: EdRecipient[] }>(`${ED}/messages/recipients`)).recipients,
  sendMessage: (message: EdSendMessageInput) =>
    api.post<{ ok: true }>(`${ED}/messages/send`, message),

  createFolder: (name: string) =>
    api.post<{ folder: { id?: number; libelle?: string } }>(`${ED}/folders`, { name }),
  renameFolder: (id: number, name: string) =>
    api.patch<{ ok: true }>(`${ED}/folders/${id}`, { name }),
  deleteFolder: (id: number) => api.del<{ ok: true }>(`${ED}/folders/${id}`),

  schoolLife: () =>
    api.get<{ absencesRetards: Raw[]; sanctionsEncouragements: Raw[] }>(`${ED}/schoollife`),
  documents: (year = '') => api.get<Record<string, Raw[]>>(`${ED}/documents${qs({ year })}`),
};

/** URL (même origine) d'un fichier École Directe, servi en streaming par le backend. */
export function edFileUrl(
  type: string,
  id: string | number,
  params: { idDevoir?: number | string; name?: string } = {},
): string {
  const idDevoir = params.idDevoir === undefined ? undefined : Number(params.idDevoir);
  return `${ED}/files/${encodeURIComponent(type)}/${encodeURIComponent(String(id))}${qs({
    idDevoir: idDevoir && Number.isFinite(idDevoir) ? idDevoir : undefined,
    name: params.name,
  })}`;
}

/** Télécharge un fichier École Directe (Blob), comme `fetchFile` d'EDP. */
export async function edDownload(
  type: string,
  id: string | number,
  params: { idDevoir?: number | string; name?: string } = {},
): Promise<Blob> {
  const res = await fetch(edFileUrl(type, id, params), { credentials: 'same-origin' });
  if (!res.ok) {
    let code = `http_${res.status}`;
    let message = 'Téléchargement impossible';
    try {
      const body = (await res.json()) as { error?: { code: string; message: string } };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
    } catch {
      /* corps non JSON */
    }
    throw new ApiError(res.status, code, message);
  }
  return res.blob();
}

/** Profil EDP (`accountsList`) : un élément par élève du compte École Directe rattaché. */
export interface EdpAccount {
  accountType: string;
  id: number;
  familyId?: number;
  firstName: string;
  lastName: string;
  email: string;
  picture: string;
  schoolName: string;
  class: [string, string];
  lastConnection?: string;
  modules: { code: string; enable: boolean; params?: Record<string, string> }[];
}

/**
 * Modules lus par les composants d'EDP : le cadre Documents de la page Compte n'apparaît que si le module
 * de documents est actif (toutes les catégories ; le backend renvoie celles qui existent).
 */
function edpModules(accountType: string): EdpAccount['modules'] {
  return [
    {
      code: accountType === 'E' ? 'DOCUMENTS_ELEVE' : 'DOCUMENTS',
      enable: true,
      params: {
        DocumentsFactureActif: '1',
        DocumentsAdministratifActif: '1',
        DocumentsNotesActif: '1',
        DocumentsVSActif: '1',
        DocumentsEntrepriseActif: '1',
      },
    },
  ];
}

export function toEdpAccounts(
  status: Pick<EdStatus, 'linked' | 'students' | 'displayName'> | null,
  fallbackName: string,
): EdpAccount[] {
  const students = status?.linked ? status.students : [];
  const split = (name: string): [string, string] => {
    const parts = name.trim().split(/\s+/);
    if (parts.length < 2) return [parts[0] ?? '', ''];
    return [parts.slice(0, -1).join(' '), parts.at(-1) ?? ''];
  };
  if (students.length === 0) {
    const [firstName, lastName] = split(fallbackName);
    return [
      {
        accountType: 'P',
        id: 0,
        firstName,
        lastName,
        email: '',
        picture: '',
        schoolName: '',
        class: ['', ''],
        modules: [],
      },
    ];
  }
  return students.map((s) => {
    const [firstName, lastName] = split(s.name);
    const accountType = students.length > 1 ? 'P' : 'E';
    return {
      accountType,
      id: s.id,
      firstName,
      lastName,
      email: '',
      picture: '',
      schoolName: '',
      class: [s.className ?? '', s.className ?? ''],
      modules: edpModules(accountType),
    };
  });
}
