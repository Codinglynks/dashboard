/**
 * Actions faites hors ligne dans le Cahier de textes : devoirs et tâches cochés « Effectué » (ou décochés).
 *
 * Elles sont gardées sur l'appareil (localStorage, par compte du panel), appliquées aux données enregistrées
 * pour que l'affichage reste juste après un rechargement, puis envoyées au serveur au retour de la connexion
 * (`flushOutbox`, appelé par EdpProvider). Seule la dernière valeur de chaque devoir ou tâche est gardée.
 */
import type { Task, TaskStatus } from '@panel/shared';
import type { Raw, SchoolSource } from './data';

export interface Pending {
  /** idDevoir de la source scolaire affichée → effectué */
  homework: Record<string, boolean>;
  /** id de tâche du panel → statut */
  tasks: Record<string, TaskStatus>;
}

/** Forme enregistrée : les devoirs de chaque source à part (leurs identifiants peuvent se recouvrir). */
interface Stored {
  /** Devoirs École Directe. */
  homework?: Record<string, boolean>;
  pronote?: Record<string, boolean>;
  tasks?: Record<string, TaskStatus>;
  /** Ancienne forme : source des devoirs de `homework`. */
  school?: SchoolSource;
}

const KEY_PREFIX = 'panel:offline:pending:';
const listeners = new Set<() => void>();
let userId: string | null = null;
let school: SchoolSource = 'ecoledirecte';

/** Compte connecté : chaque compte a sa propre file (rien n'est envoyé au nom d'un autre). */
export function setOutboxUser(id: string | null): void {
  userId = id;
  listeners.forEach((l) => l());
}

/**
 * Source scolaire affichée (`setSchoolSource`) : seuls ses devoirs sont appliqués et envoyés ; ceux de
 * l'autre source restent sur l'appareil jusqu'à ce qu'elle soit de nouveau affichée.
 */
export function setOutboxSchool(next: SchoolSource): void {
  if (next === school) return;
  school = next;
  listeners.forEach((l) => l());
}

function empty(): Pending {
  return { homework: {}, tasks: {} };
}

function readStored(): Stored {
  if (!userId) return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY_PREFIX + userId) ?? 'null') as Stored | null;
    if (!parsed) return {};
    if (parsed.school === 'pronote') return { pronote: parsed.homework, tasks: parsed.tasks };
    return parsed;
  } catch {
    return {};
  }
}

export function readOutbox(source: SchoolSource = school): Pending {
  if (!userId) return empty();
  const stored = readStored();
  return {
    homework: (source === 'pronote' ? stored.pronote : stored.homework) ?? {},
    tasks: stored.tasks ?? {},
  };
}

function write(pending: Pending, source: SchoolSource = school): void {
  if (!userId) return;
  const stored = readStored();
  const next: Stored = {
    homework: source === 'pronote' ? stored.homework : pending.homework,
    pronote: source === 'pronote' ? pending.homework : stored.pronote,
    tasks: pending.tasks,
  };
  const size = (r?: Record<string, unknown>) => Object.keys(r ?? {}).length;
  try {
    if (size(next.homework) + size(next.pronote) + size(next.tasks) === 0)
      localStorage.removeItem(KEY_PREFIX + userId);
    else localStorage.setItem(KEY_PREFIX + userId, JSON.stringify(next));
  } catch {
    /* stockage indisponible : l'action reste affichée jusqu'au rechargement */
  }
  listeners.forEach((l) => l());
}

export function pendingCount(pending: Pending = readOutbox()): number {
  return Object.keys(pending.homework).length + Object.keys(pending.tasks).length;
}

export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function queueHomeworkDone(done: number[], notDone: number[]): void {
  const pending = readOutbox();
  for (const id of done) pending.homework[id] = true;
  for (const id of notDone) pending.homework[id] = false;
  write(pending);
}

export function queueTaskStatus(id: string, status: TaskStatus): void {
  const pending = readOutbox();
  pending.tasks[id] = status;
  write(pending);
}

export function clearOutbox(): void {
  write(empty());
}

// --- Données affichées -------------------------------------------------------------------------------

/** Liste des devoirs à venir (`/api/ecoledirecte/homework`) : `effectue` des devoirs en attente. */
export function applyToHomeworkList(
  days: Record<string, Raw[]>,
  pending: Pending = readOutbox(),
): Record<string, Raw[]> {
  if (Object.keys(pending.homework).length === 0) return days;
  return Object.fromEntries(
    Object.entries(days).map(([day, items]) => [
      day,
      items.map((item) => {
        const done = pending.homework[String(item.idDevoir)];
        return done === undefined ? item : { ...item, effectue: done };
      }),
    ]),
  );
}

/** Journée du cahier de textes (`/api/ecoledirecte/homework/:date`) : `aFaire.effectue`. */
export function applyToHomeworkDay(matieres: Raw[], pending: Pending = readOutbox()): Raw[] {
  if (Object.keys(pending.homework).length === 0) return matieres;
  return matieres.map((matiere) => {
    const done = pending.homework[String(matiere.id)];
    const aFaire = matiere.aFaire as Raw | undefined;
    return done === undefined || !aFaire
      ? matiere
      : { ...matiere, aFaire: { ...aFaire, effectue: done } };
  });
}

export function applyToTasks(tasks: Task[], pending: Pending = readOutbox()): Task[] {
  if (Object.keys(pending.tasks).length === 0) return tasks;
  return tasks.map((task) => {
    const status = pending.tasks[task.id];
    if (status === undefined || status === task.status) return task;
    return {
      ...task,
      status,
      completedAt: status === 'done' ? (task.completedAt ?? new Date().toISOString()) : null,
    };
  });
}

// --- Envoi au serveur --------------------------------------------------------------------------------

export interface OutboxSenders {
  /** `to` : source des devoirs envoyés (celle affichée au début de l'envoi). */
  homework: (done: number[], notDone: number[], to: SchoolSource) => Promise<unknown>;
  task: (id: string, status: TaskStatus) => Promise<unknown>;
  /** Vrai si l'action n'a pas été traitée, faute de connexion ou à cause d'une limite : elle est gardée. */
  canRetryLater: (err: unknown) => boolean;
}

let flushing: Promise<boolean> | null = null;

/**
 * Envoie les actions en attente. Une action refusée par le serveur (tâche supprimée entre-temps…) est
 * abandonnée ; une action qui n'a pas pu partir reste en attente. Renvoie vrai si quelque chose a été envoyé.
 */
export function flushOutbox(send: OutboxSenders): Promise<boolean> {
  flushing ??= run(send).finally(() => {
    flushing = null;
  });
  return flushing;
}

async function run(send: OutboxSenders): Promise<boolean> {
  // Source fixée pour tout l'envoi : un changement d'affichage pendant l'envoi ne redirige rien.
  const source = school;
  const pending = readOutbox(source);
  if (pendingCount(pending) === 0) return false;
  let sent = false;
  const homework = Object.entries(pending.homework);
  if (homework.length > 0) {
    const done = homework.filter(([, d]) => d).map(([id]) => Number(id));
    const notDone = homework.filter(([, d]) => !d).map(([id]) => Number(id));
    try {
      await send.homework(done, notDone, source);
      sent = true;
    } catch (err) {
      if (send.canRetryLater(err)) return sent;
      console.error(err);
    }
    forget(source, (p) => {
      for (const [id, d] of homework) if (p.homework[id] === d) delete p.homework[id];
    });
  }
  for (const [id, status] of Object.entries(pending.tasks)) {
    try {
      await send.task(id, status);
      sent = true;
    } catch (err) {
      if (send.canRetryLater(err)) return sent;
      console.error(err);
    }
    forget(source, (p) => {
      if (p.tasks[id] === status) delete p.tasks[id];
    });
  }
  return sent;
}

/** Retire des actions envoyées, sans perdre celles ajoutées pendant l'envoi. */
function forget(source: SchoolSource, update: (pending: Pending) => void): void {
  const pending = readOutbox(source);
  update(pending);
  write(pending, source);
}
