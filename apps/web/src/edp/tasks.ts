/**
 * Tâches du panel (`/api/tasks`) : seul module qui parle à cette API pour le Cahier de textes
 * (les devoirs École Directe passent par `data.ts`).
 */
import type { Task, TaskInput, TaskPatch } from '@panel/shared';
import { api } from '../api';

export const taskData = {
  list: async () => (await api.get<{ tasks: Task[] }>('/api/tasks')).tasks,
  create: async (input: Partial<TaskInput> & { title: string }) =>
    (await api.post<{ task: Task }>('/api/tasks', input)).task,
  update: async (id: string, patch: TaskPatch) =>
    (await api.patch<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}`, patch)).task,
  remove: (id: string) => api.del<{ ok: true }>(`/api/tasks/${encodeURIComponent(id)}`),
  /** Retire l'événement Google Agenda d'une tâche planifiée (la tâche reste ouverte). */
  unschedule: (id: string) =>
    api.del<{ ok: true }>(`/api/calendar/schedule/${encodeURIComponent(id)}`),
  /** Fuseau de l'utilisateur (réglages de temps libre), pour ranger les tâches par jour. */
  timezone: async () => (await api.get<{ timezone: string }>('/api/settings')).timezone,
};
