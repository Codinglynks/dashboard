import { describe, expect, it } from 'vitest';
import { planTasks, sortForPlanning, type PlannableTask } from '../src/services/planner';

const H = 3600_000;
const T0 = Date.parse('2026-03-02T00:00:00Z');

const task = (id: string, over: Partial<PlannableTask> = {}): PlannableTask => ({
  id,
  title: `Tâche ${id}`,
  priority: 'normal',
  dueAt: null,
  estimatedMinutes: 60,
  createdAt: T0,
  ...over,
});

const slot = (startH: number, endH: number) => ({ start: T0 + startH * H, end: T0 + endH * H });

describe('ordre de planification', () => {
  it('priorité d’abord, puis échéance, puis ancienneté', () => {
    const sorted = sortForPlanning([
      task('low-soon', { priority: 'low', dueAt: T0 + H }),
      task('normal-late', { dueAt: T0 + 100 * H }),
      task('normal-soon', { dueAt: T0 + 10 * H }),
      task('urgent', { priority: 'urgent' }),
      task('normal-none', { createdAt: T0 - 5 }),
      task('high', { priority: 'high', dueAt: T0 + 50 * H }),
    ]);
    expect(sorted.map((t) => t.id)).toEqual([
      'urgent',
      'high',
      'normal-soon',
      'normal-late',
      'normal-none',
      'low-soon',
    ]);
  });
});

describe('planTasks', () => {
  it('place les tâches dans les créneaux libres, au plus tôt, sans chevauchement', () => {
    const { planned, unplanned } = planTasks(
      [task('a', { priority: 'high' }), task('b'), task('c', { estimatedMinutes: 30 })],
      [slot(8, 10), slot(14, 15)],
      { nowMs: T0 },
    );
    expect(unplanned).toEqual([]);
    expect(planned.map((p) => [p.taskId, (p.start - T0) / H, (p.end - T0) / H])).toEqual([
      ['a', 8, 9],
      ['b', 9, 10],
      ['c', 14, 14.5],
    ]);
  });

  it('respecte l’échéance : pas de créneau qui finit après', () => {
    const { planned, unplanned } = planTasks(
      [task('deadline', { dueAt: T0 + 11 * H })],
      [slot(12, 14), slot(8, 9.5)],
      { nowMs: T0 },
    );
    expect(planned[0]).toMatchObject({ taskId: 'deadline', start: T0 + 8 * H, end: T0 + 9 * H });
    expect(unplanned).toEqual([]);

    const none = planTasks([task('late', { dueAt: T0 + 7 * H })], [slot(8, 10)], { nowMs: T0 });
    expect(none.planned).toEqual([]);
    expect(none.unplanned).toEqual([{ taskId: 'late', reason: 'no_slot_before_due' }]);
  });

  it('une tâche en retard est quand même proposée', () => {
    const { planned } = planTasks([task('overdue', { dueAt: T0 - 2 * H })], [slot(8, 10)], {
      nowMs: T0,
    });
    expect(planned).toHaveLength(1);
  });

  it('ignore les créneaux passés et tronque un créneau en cours', () => {
    const { planned } = planTasks([task('a', { estimatedMinutes: 30 })], [slot(7, 9)], {
      nowMs: T0 + 8 * H,
    });
    expect(planned[0]).toMatchObject({ start: T0 + 8 * H, end: T0 + 8.5 * H });
    const past = planTasks([task('a')], [slot(1, 3)], { nowMs: T0 + 5 * H });
    expect(past.planned).toEqual([]);
    expect(past.unplanned[0]!.reason).toBe('no_slot');
  });

  it('signale les tâches trop longues et utilise 60 min par défaut', () => {
    const r = planTasks(
      [task('long', { estimatedMinutes: 240 }), task('default', { estimatedMinutes: null })],
      [slot(8, 10)],
      { nowMs: T0 },
    );
    expect(r.unplanned).toEqual([{ taskId: 'long', reason: 'too_long' }]);
    expect(r.planned[0]).toMatchObject({ taskId: 'default', end: T0 + 9 * H });
  });

  it('une tâche prioritaire passe avant dans un créneau unique', () => {
    const r = planTasks([task('normal'), task('urgent', { priority: 'urgent' })], [slot(8, 9)], {
      nowMs: T0,
    });
    expect(r.planned.map((p) => p.taskId)).toEqual(['urgent']);
    expect(r.unplanned.map((u) => u.taskId)).toEqual(['normal']);
  });
});
