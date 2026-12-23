/**
 * Tâches du panel (`/api/tasks`) : seul module qui parle à cette API pour le Cahier de textes
 * (les devoirs École Directe passent par `data.ts`).
 */
import type {
  RevisionAvailability,
  RevisionCalendar,
  RevisionCreateInput,
  RevisionPlan,
  RevisionObjectives,
  RevisionObjectivesInput,
  RevisionResult,
  RevisionUpdateInput,
  Task,
  TaskInput,
  TaskPatch,
  TasksResponse,
  TaskStatus,
} from '@panel/shared';
import { api, isOfflineError } from '../api';
import { applyToTasks, queueTaskStatus } from './outbox';

export const taskData = {
  // Les tâches cochées hors ligne (outbox.ts) gardent leur nouveau statut tant qu'il n'a pas été envoyé.
  list: async (): Promise<TasksResponse> => {
    // Réponse enregistrée hors ligne par une version précédente : sans plans de révision.
    const {
      tasks,
      revisionPlans = [],
      revisionRemovals = [],
    } = await api.get<TasksResponse>('/api/tasks');
    return { tasks: applyToTasks(tasks), revisionPlans, revisionRemovals };
  },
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
  remove: (id: string) => api.del<RevisionCalendar>(`/api/tasks/${encodeURIComponent(id)}`),
  /** Retire l'événement Google Agenda d'une tâche planifiée (la tâche reste ouverte). */
  unschedule: (id: string) =>
    api.del<{ ok: true }>(`/api/calendar/schedule/${encodeURIComponent(id)}`),
  /** Créneaux libres et temps occupé avant un contrôle ; `google: false` ne lit pas Google Agenda. */
  revisionAvailability: (examDate: string, opts: { planId?: string; google: boolean }) => {
    const query = new URLSearchParams({ examDate, google: opts.google ? '1' : '0' });
    if (opts.planId) query.set('planId', opts.planId);
    return api.get<RevisionAvailability>(`/api/revision/availability?${query.toString()}`);
  },
  /** Crée le plan de révision d'un contrôle, ou remplace les séances à faire de `plan`. */
  saveRevision: (plan: RevisionPlan | null, input: RevisionCreateInput & RevisionUpdateInput) =>
    plan
      ? api.put<RevisionResult>(`/api/revision/plans/${encodeURIComponent(plan.id)}`, input)
      : api.post<RevisionResult>('/api/revision/plans', input),
  /** Objectifs des séances à faire, par l'IA reliée. */
  proposeObjectives: async (input: RevisionObjectivesInput) =>
    (await api.post<RevisionObjectives>('/api/revision/objectives', input)).objectives,
  /** Garde le plan tel quel : ce changement du contrôle n'est plus signalé. */
  keepRevision: async (planId: string, dismissedChange: string) =>
    (
      await api.patch<{ plan: RevisionPlan }>(`/api/revision/plans/${encodeURIComponent(planId)}`, {
        dismissedChange,
      })
    ).plan,
  moveSession: async (id: string, input: { start: string; minutes: number }) =>
    (await api.patch<{ task: Task }>(`/api/revision/sessions/${encodeURIComponent(id)}`, input))
      .task,
  removeRevision: (planId: string) =>
    api.del<RevisionCalendar>(`/api/revision/plans/${encodeURIComponent(planId)}`),
  /** Ajoute le plan à Google Agenda, ou envoie seulement ce qui manque. */
  sendRevision: (planId: string) =>
    api.post<RevisionResult>(`/api/revision/plans/${encodeURIComponent(planId)}/sync`, {}),
  /** Envoie ce qui attend et reprend les changements faits dans Google Agenda ; `force` : sans délai entre deux lectures. */
  syncRevisions: (force: boolean) =>
    api.post<{ changed: boolean; calendarError: string | null }>('/api/revision/sync', { force }),
  /** Fuseau de l'utilisateur (réglages de temps libre), pour ranger les tâches par jour. */
  timezone: async () => (await api.get<{ timezone: string }>('/api/settings')).timezone,
};
