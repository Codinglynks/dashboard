import { describe, expect, it } from 'vitest';
import type { RevisionRemoval, Task } from '@panel/shared';
import { calendarGaps, taskContentHtml } from '../src/edp/tasks-adapter';

const REF = '1201:9107';
const session = (over: Partial<Task>): Task => ({
  id: 'a',
  title: 'Réviser : MATHEMATIQUES',
  description: null,
  estimatedMinutes: 45,
  priority: 'normal',
  dueAt: null,
  status: 'todo',
  source: 'manual',
  sourceRef: null,
  sourceUrl: null,
  scheduledStart: '2027-01-05T16:30:00.000Z',
  scheduledEnd: '2027-01-05T17:15:00.000Z',
  calendarEventId: null,
  createdAt: '2027-01-04T06:00:00.000Z',
  updatedAt: '2027-01-04T06:00:00.000Z',
  completedAt: null,
  linkedRef: REF,
  linkedDate: '2027-01-12',
  linkedSubject: 'MATHEMATIQUES',
  planId: 'p',
  calendarState: 'synced',
  ...over,
});
const removal = (over: Partial<RevisionRemoval> = {}): RevisionRemoval => ({
  id: 'x',
  homeworkRef: REF,
  start: '2027-01-05T16:30:00.000Z',
  ...over,
});

describe('séances que Google Agenda n’a pas reçues', () => {
  it('rien à signaler : à jour, ou plan gardé dans Panel', () => {
    expect(calendarGaps(REF, [session({})], [])).toBeNull();
    expect(calendarGaps(REF, [session({ calendarState: null })], [])).toBeNull();
    // Copie hors ligne d'une version précédente.
    expect(calendarGaps(REF, [session({ calendarState: undefined })], [])).toBeNull();
    expect(calendarGaps(REF, [], [removal({ homeworkRef: '1201:9999' })])).toBeNull();
  });

  it('distingue ce qui manque, ce qui a changé et ce qui reste à retirer', () => {
    const missing = session({ id: 'm', calendarState: 'pending' });
    const outdated = session({ id: 'o', calendarState: 'pending', calendarEventId: 'panelo' });
    const removed = removal();
    expect(calendarGaps(REF, [session({}), missing, outdated], [removed])).toEqual({
      missing: [missing],
      outdated: [outdated],
      removals: [removed],
    });
    // Plan supprimé : il ne reste que l'événement à retirer.
    expect(calendarGaps(REF, [], [removed])).toEqual({
      missing: [],
      outdated: [],
      removals: [removed],
    });
  });

  it('la carte de la séance le dit aussi', () => {
    expect(taskContentHtml(session({}))).not.toContain('Google Agenda');
    expect(taskContentHtml(session({ calendarState: 'pending' }))).toContain(
      'Pas encore ajoutée à Google Agenda.',
    );
    expect(taskContentHtml(session({ calendarState: 'pending', calendarEventId: 'e' }))).toContain(
      'Pas encore à jour dans Google Agenda.',
    );
  });
});
