import type { Priority } from '@panel/shared';
import type { Interval } from './slots';

export interface PlannableTask {
  id: string;
  title: string;
  priority: Priority;
  /** ms epoch UTC, null = sans échéance */
  dueAt: number | null;
  estimatedMinutes: number | null;
  createdAt: number;
}

export interface PlannedSlot {
  taskId: string;
  title: string;
  start: number;
  end: number;
}

export interface Unplanned {
  taskId: string;
  reason: 'no_slot_before_due' | 'too_long' | 'no_slot';
}

export const DEFAULT_TASK_MINUTES = 60;

const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

/** Ordre de traitement : priorité d'abord, puis échéance la plus proche, puis ancienneté. */
export function sortForPlanning(tasks: PlannableTask[]): PlannableTask[] {
  return [...tasks].sort(
    (a, b) =>
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      (a.dueAt ?? Number.POSITIVE_INFINITY) - (b.dueAt ?? Number.POSITIVE_INFINITY) ||
      a.createdAt - b.createdAt,
  );
}

/**
 * Propose un créneau par tâche (premier créneau libre assez long, au plus tôt), en respectant
 * l'échéance quand elle n'est pas déjà dépassée. Ne crée rien : ce sont de simples propositions
 * que l'utilisateur valide une à une. Fonction pure.
 */
export function planTasks(
  tasks: PlannableTask[],
  freeSlots: Interval[],
  opts: { nowMs: number; defaultMinutes?: number } = { nowMs: Date.now() },
): { planned: PlannedSlot[]; unplanned: Unplanned[] } {
  // Copie mutable des créneaux, jamais dans le passé.
  const slots = freeSlots
    .map((s) => ({ start: Math.max(s.start, opts.nowMs), end: s.end }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  const longest = slots.reduce((m, s) => Math.max(m, s.end - s.start), 0);

  const planned: PlannedSlot[] = [];
  const unplanned: Unplanned[] = [];

  for (const task of sortForPlanning(tasks)) {
    const durationMs =
      (task.estimatedMinutes ?? opts.defaultMinutes ?? DEFAULT_TASK_MINUTES) * 60_000;
    if (durationMs > longest) {
      unplanned.push({ taskId: task.id, reason: slots.length ? 'too_long' : 'no_slot' });
      continue;
    }
    const deadline = task.dueAt !== null && task.dueAt > opts.nowMs ? task.dueAt : null;
    const slot = slots.find(
      (s) =>
        s.end - s.start >= durationMs && (deadline === null || s.start + durationMs <= deadline),
    );
    if (!slot) {
      unplanned.push({
        taskId: task.id,
        reason: deadline === null ? 'no_slot' : 'no_slot_before_due',
      });
      continue;
    }
    planned.push({
      taskId: task.id,
      title: task.title,
      start: slot.start,
      end: slot.start + durationMs,
    });
    slot.start += durationMs; // le créneau consommé n'est plus disponible
  }
  return { planned, unplanned };
}
