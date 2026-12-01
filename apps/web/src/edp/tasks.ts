/**
 * Tâches du panel (`/api/tasks`) : seul module qui parle à cette API pour le Cahier de textes
 * (les devoirs École Directe passent par `data.ts`).
 */
import type { Task, TaskInput, TaskPatch, TaskStatus } from '@panel/shared';
import { api, isOfflineError } from '../api';
import { applyToTasks, queueTaskStatus } from './outbox';

export const taskData = {
  // Les tâches cochées hors ligne (outbox.ts) gardent leur nouveau statut tant qu'il n'a pas été envoyé.
  list: async () => applyToTasks((await api.get<{ tasks: Task[] }>('/api/tasks')).tasks),
  create: async (input: Partial<TaskInput> & { title: string }) =>
    (await api.post<{ task: Task }>('/api/tasks', input)).task,
  update: async (id: string, patch: TaskPatch) =>
    (await api.patch<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}`, patch)).task,
  /** Coche / décoche une tâche ; hors ligne, le changement est gardé (renvoie alors `null`). */
  setStatus: async (id: string, status: TaskStatus): Promise<Task | null> => {
    try {
      return await taskData.update(id, { status });
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      queueTaskStatus(id, status);
      return null;
    }
  },
  remove: (id: string) => api.del<{ ok: true }>(`/api/tasks/${encodeURIComponent(id)}`),
  /** Retire l'événement Google Agenda d'une tâche planifiée (la tâche reste ouverte). */
  unschedule: (id: string) =>
    api.del<{ ok: true }>(`/api/calendar/schedule/${encodeURIComponent(id)}`),
  /** Fuseau de l'utilisateur (réglages de temps libre), pour ranger les tâches par jour. */
  timezone: async () => (await api.get<{ timezone: string }>('/api/settings')).timezone,
};
