/**
 * Tâches du panel dans le Cahier de textes d'EDP : conversion d'une tâche en « devoir » au format
 * attendu par les composants d'EDP (`sortDayHomeworks`), fusion avec les devoirs École Directe et
 * routage des actions. Fonctions pures, utilisées par `EdpProvider`.
 *
 * - Une tâche reçoit un id **négatif** stable (hachage de son uuid) : les ids École Directe sont
 *   positifs, et `DetailedTask` d'EDP compare `parseInt(hash)` à `task.id`.
 * - Dans chaque journée, les devoirs École Directe restent en tête (`Notebook` ne recharge un jour que
 *   si son premier élément n'a pas de contenu) ; une tâche liée suit immédiatement son devoir.
 * - Les tâches dérivées d'un devoir (source `ecoledirecte`, créées pour le planifier) ne sont jamais
 *   affichées : c'est le devoir qui fait office de carte.
 */
import { homeworkRef } from '@panel/shared';
import type { Priority, RevisionPlan, RevisionRemoval, Task, TaskStatus } from '@panel/shared';
import { dayOf, fmtDateTime, fmtDayLong, fmtDuration, fmtTime } from '../format';
import { changeBadge, changeText } from '../panel/revision/exam-changes';
import type { ExamChange } from '../panel/revision/exam-changes';
import { fnv1a } from '../vendor/edp/utils/utils';

/** Code et libellé « matière » d'une tâche du panel. */
export const PANEL_SUBJECT_CODE = 'PERSO';
export const PANEL_TEACHER = 'Perso';

/** Badge de priorité (cotes d'`.interrogation-alert`), seulement pour les priorités hautes. */
export const PRIORITY_BADGE: Partial<Record<Priority, string>> = {
  urgent: 'urgent',
  high: 'prioritaire',
};

const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

/** Élément du cahier de texte d'EDP (devoir, contenu de séance ou tâche du panel). */
export interface EdpHomeworkItem {
  id: number | string;
  type: 'task' | 'sessionContent';
  subject: string;
  subjectCode?: string;
  addDate?: string;
  isInterrogation?: boolean;
  isDone?: boolean;
  teacher?: string;
  content?: string;
  files?: unknown[];
  sessionContent?: string;
  sessionContentFiles?: unknown[];
  [key: string]: unknown;
}

export type EdpHomeworks = Record<string, EdpHomeworkItem[]>;

export interface PanelTaskItem extends EdpHomeworkItem {
  id: number;
  type: 'task';
  panelTask: Task;
  panelBadge: string | null;
  /** Classe du badge (couleur par priorité, `panel.css`). */
  panelBadgeClass: string;
}

/** Contrôle à venir (`upcomingAssignments` d'EDP) : `index` = position dans la journée. */
export interface EdpUpcomingAssignment {
  id: number | string;
  date?: string;
  index?: number;
  [key: string]: unknown;
}

// --- Identifiants -----------------------------------------------------------------------------------

/** Id numérique stable (négatif, jamais 0) d'une tâche du panel. */
export function panelTaskNumericId(taskId: string): number {
  return -((fnv1a(taskId) % 2147483647) + 1);
}

export function isPanelItem(item: unknown): item is PanelTaskItem {
  return (
    typeof item === 'object' &&
    item !== null &&
    typeof (item as PanelTaskItem).id === 'number' &&
    (item as PanelTaskItem).id < 0 &&
    'panelTask' in item
  );
}

export function findTaskByNumericId(tasks: Task[] | undefined, id: number): Task | undefined {
  return tasks?.find((t) => panelTaskNumericId(t.id) === id);
}

/** Plan de révision d'un contrôle et ses séances ; un plan sans séance n'existe plus (l'API le supprime). */
export function revisionOf(
  ref: string,
  plans: RevisionPlan[],
  tasks: Task[] | undefined,
): { plan: RevisionPlan; sessions: Task[] } | null {
  const plan = plans.find((p) => p.homeworkRef === ref);
  const sessions = plan ? (tasks ?? []).filter((t) => t.planId === plan.id) : [];
  return plan && sessions.length > 0 ? { plan, sessions } : null;
}

/** Ce que Google Agenda n'a pas encore reçu d'un plan de révision. */
export interface CalendarGaps {
  /** Séances jamais ajoutées. */
  missing: Task[];
  /** Séances modifiées depuis leur ajout. */
  outdated: Task[];
  /** Séances supprimées dans Panel, mais pas dans Google Agenda. */
  removals: RevisionRemoval[];
}

/** `null` : Google Agenda est à jour. */
export function calendarGaps(
  ref: string,
  sessions: Task[],
  removals: RevisionRemoval[],
): CalendarGaps | null {
  const pending = sessions.filter((t) => t.calendarState === 'pending');
  const gaps = {
    missing: pending.filter((t) => !t.calendarEventId),
    outdated: pending.filter((t) => t.calendarEventId),
    removals: removals.filter((r) => r.homeworkRef === ref),
  };
  return pending.length + gaps.removals.length > 0 ? gaps : null;
}

// --- Conversion -------------------------------------------------------------------------------------

const escapeOnce = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * EDP décode le contenu (base64), puis le « déséchappe » une fois avant de l'assainir : le texte saisi
 * est donc échappé deux fois pour s'afficher tel quel (un « <b> » tapé reste du texte).
 */
const escapeText = (text: string) => escapeOnce(escapeOnce(text));

function toBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Créneau Google Agenda d'une tâche planifiée (« mar. 2 déc., 17:00 – 17:30 »), sinon null. */
export function scheduledLabel(task: Task, tz?: string): string | null {
  if (!task.scheduledStart || !task.scheduledEnd) return null;
  return `${fmtDateTime(task.scheduledStart, tz)} – ${fmtTime(task.scheduledEnd, tz)}`;
}

/** Contenu détaillé d'une tâche (HTML encodé comme les devoirs École Directe) : jamais vide. */
export function taskContentHtml(task: Task, tz?: string, change?: ExamChange): string {
  const parts: string[] = [];
  const description = task.description?.trim();
  if (description) {
    for (const paragraph of description.split(/\n{2,}/)) {
      parts.push(`<p>${paragraph.split('\n').map(escapeText).join('<br>')}</p>`);
    }
  }
  if (task.planId && task.linkedSubject && task.linkedDate) {
    const exam = `${task.linkedSubject} du ${fmtDayLong(task.linkedDate)}`;
    parts.push(`<p>Pour le contrôle de ${escapeText(exam)}.</p>`);
    if (change) parts.push(`<p>${escapeText(changeText(change))}</p>`);
    parts.push(`<p>Séance : ${escapeText(scheduledLabel(task, tz) ?? '')}</p>`);
    if (task.calendarState === 'pending') {
      const state = task.calendarEventId ? 'à jour dans' : 'ajoutée à';
      parts.push(`<p>Pas encore ${state} Google Agenda.</p>`);
    }
    return parts.join('');
  }
  if (task.linkedRef && task.linkedSubject) {
    parts.push(`<p>Pour le devoir de ${escapeText(task.linkedSubject)}.</p>`);
  }
  if (task.estimatedMinutes) {
    parts.push(`<p>Durée estimée : ${fmtDuration(task.estimatedMinutes)}</p>`);
  }
  const scheduled = scheduledLabel(task, tz);
  if (scheduled) parts.push(`<p>Événement dans votre agenda : ${escapeText(scheduled)}</p>`);
  if (parts.length === 0) parts.push('<p>Aucune description.</p>');
  return parts.join('');
}

/** Jour (AAAA-MM-JJ) où la tâche apparaît dans le Cahier de textes. */
export function taskNotebookDate(task: Task, tz: string, today: string): string {
  // Séance de révision : le jour où elle a lieu, et non celui du contrôle.
  if (task.planId && task.scheduledStart) return dayOf(task.scheduledStart, tz);
  if (task.linkedRef && task.linkedDate) return task.linkedDate;
  if (task.dueAt) return dayOf(task.dueAt, tz);
  // Sans échéance : aujourd'hui tant qu'elle est ouverte, puis le jour où elle a été faite.
  if (task.status === 'done' && task.completedAt) return dayOf(task.completedAt, tz);
  return today;
}

/** Badge d'une carte : contrôle à revoir, heure d'une séance, ou priorité haute. */
function badgeOf(task: Task, tz?: string, change?: ExamChange) {
  if (change) return { text: changeBadge(change), type: 'high' };
  if (task.planId && task.scheduledStart)
    return { text: fmtTime(task.scheduledStart, tz), type: 'session' };
  return { text: PRIORITY_BADGE[task.priority] ?? null, type: task.priority };
}

/** `change` : le contrôle de cette séance de révision a été déplacé ou annulé. */
export function taskToEdpHomework(task: Task, tz?: string, change?: ExamChange): PanelTaskItem {
  const badge = badgeOf(task, tz, change);
  return {
    id: panelTaskNumericId(task.id),
    type: 'task',
    subjectCode: PANEL_SUBJECT_CODE,
    subject: task.title,
    addDate: task.createdAt,
    isInterrogation: false,
    isDone: task.status === 'done',
    teacher: PANEL_TEACHER,
    content: toBase64Utf8(taskContentHtml(task, tz, change)),
    files: [],
    sessionContent: '',
    sessionContentFiles: [],
    panelTask: task,
    panelBadge: badge.text,
    panelBadgeClass: `panel-badge panel-badge-${badge.type}`,
  };
}

// --- Fusion -----------------------------------------------------------------------------------------

export interface MergeOptions {
  tz: string;
  /** Aujourd'hui (AAAA-MM-JJ) dans le fuseau de l'utilisateur. */
  today: string;
  /** Élève École Directe choisi (références `{élève}:{idDevoir}`). */
  studentId: number | null;
  /** École Directe rattaché : tant que ses devoirs ne sont pas chargés, rien n'est affiché. */
  edExpected: boolean;
  /** Source des devoirs affichés (préfixe des références Pronote, voir `homeworkRef`). */
  school?: 'ecoledirecte' | 'pronote';
  /** Contrôles déplacés ou annulés, par plan de révision. */
  examChanges?: ReadonlyMap<string, ExamChange>;
}

/** Tâche jamais affichée : dérivée d'un devoir, ou importée pour un devoir déjà présent. */
export function isHiddenTask(task: Task, edRefs: ReadonlySet<string>): boolean {
  return task.source === 'ecoledirecte' || (task.sourceRef !== null && edRefs.has(task.sourceRef));
}

function compareTasks(a: Task, b: Task): number {
  return (
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9') ||
    (a.scheduledStart ?? '9').localeCompare(b.scheduledStart ?? '9') ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * Devoirs École Directe + tâches, par jour. Les objets École Directe sont repris tels quels (EDP les
 * modifie en place, par exemple pour « effectué »).
 */
export function mergeTasksIntoHomeworks(
  ed: EdpHomeworks | undefined,
  tasks: Task[] | undefined,
  opts: MergeOptions,
): EdpHomeworks | undefined {
  if (ed === undefined && opts.edExpected) return undefined;
  const base = ed ?? {};
  if (!tasks?.length) return ed ?? {};

  const refOf = (id: number | string) =>
    opts.studentId === null ? null : homeworkRef(opts.studentId, id, opts.school);
  const edRefs = new Set<string>();
  for (const items of Object.values(base)) {
    for (const item of items) {
      const ref = item.type === 'task' ? refOf(item.id) : null;
      if (ref) edRefs.add(ref);
    }
  }

  const toItem = (task: Task) =>
    taskToEdpHomework(task, opts.tz, opts.examChanges?.get(task.planId ?? ''));
  const byDate = new Map<string, Task[]>();
  for (const task of [...tasks].sort(compareTasks)) {
    if (isHiddenTask(task, edRefs)) continue;
    const date = taskNotebookDate(task, opts.tz, opts.today);
    byDate.set(date, [...(byDate.get(date) ?? []), task]);
  }

  const merged: EdpHomeworks = { ...base };
  for (const [date, dayTasks] of byDate) {
    const items = [...(base[date] ?? [])];
    const unplaced: Task[] = [];
    // Tâches liées : juste après leur devoir (dans l'ordre de tri), les autres à la fin de la journée.
    const afterHomework = new Map<number, Task[]>();
    for (const task of dayTasks) {
      const index = task.linkedRef
        ? items.findIndex((i) => i.type === 'task' && refOf(i.id) === task.linkedRef)
        : -1;
      if (index === -1) unplaced.push(task);
      else afterHomework.set(index, [...(afterHomework.get(index) ?? []), task]);
    }
    const day: EdpHomeworkItem[] = [];
    items.forEach((item, index) => {
      day.push(item);
      for (const task of afterHomework.get(index) ?? []) day.push(toItem(task));
    });
    for (const task of unplaced) day.push(toItem(task));
    merged[date] = day;
  }
  return merged;
}

/**
 * Inverse de la fusion, avant l'écriture dans le magasin École Directe : retire les tâches, et les
 * journées qui n'existaient que pour elles (sinon `Notebook` croirait la journée déjà chargée).
 */
export function stripPanelItems(
  merged: EdpHomeworks,
  edStore: EdpHomeworks | undefined,
): EdpHomeworks {
  const out: EdpHomeworks = {};
  for (const [date, items] of Object.entries(merged)) {
    const kept = items.filter((item) => !isPanelItem(item));
    if (kept.length > 0 || (edStore && date in edStore)) out[date] = kept;
  }
  return out;
}

/** Contrôles à venir : index recalculés dans les journées fusionnées (une tâche liée décale les devoirs). */
export function remapUpcomingAssignments(
  upcoming: EdpUpcomingAssignment[] | undefined,
  merged: EdpHomeworks | undefined,
): EdpUpcomingAssignment[] | undefined {
  if (!upcoming || !merged) return upcoming;
  return upcoming.map((u) => {
    if (u.date === undefined || u.index === undefined) return u;
    const index = merged[u.date]?.findIndex((i) => i.id === u.id) ?? -1;
    return index === -1 || index === u.index ? u : { ...u, index };
  });
}

// --- Actions ----------------------------------------------------------------------------------------

export interface DoneRequest {
  tasksDone?: Array<number | string>;
  tasksNotDone?: Array<number | string>;
}

/** « Effectué » : ids positifs → École Directe, ids négatifs → tâches du panel. */
export function routeDone(
  request: DoneRequest,
  tasks: Task[] | undefined,
): {
  ed: { tasksDone: number[]; tasksNotDone: number[] };
  panel: Array<{ taskId: string; status: TaskStatus }>;
} {
  const ed = { tasksDone: [] as number[], tasksNotDone: [] as number[] };
  const panel: Array<{ taskId: string; status: TaskStatus }> = [];
  const route = (ids: Array<number | string> | undefined, done: boolean) => {
    for (const raw of ids ?? []) {
      const id = Number(raw);
      if (!Number.isSafeInteger(id) || id === 0) continue;
      if (id > 0) (done ? ed.tasksDone : ed.tasksNotDone).push(id);
      else {
        const task = findTaskByNumericId(tasks, id);
        if (task) panel.push({ taskId: task.id, status: done ? 'done' : 'todo' });
      }
    }
  };
  route(request.tasksDone, true);
  route(request.tasksNotDone, false);
  return { ed, panel };
}
