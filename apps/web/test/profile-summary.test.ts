import { describe, expect, it } from 'vitest';
import { homeworkProgress, nextExam } from '../src/panel/account/summary';
import type { EdpHomeworks } from '../src/edp/tasks-adapter';

const item = (id: number, extra = {}) => ({
  id,
  type: 'task' as const,
  subject: 'MATHS',
  ...extra,
});
const today = '2026-12-26';

describe("résumé de l'année", () => {
  it('compte les devoirs des 7 prochains jours, sans les tâches ni les contenus de séance', () => {
    const homeworks: EdpHomeworks = {
      '2026-12-25': [item(1)],
      '2026-12-26': [item(2, { isDone: true }), item(-3, { panelTask: {} })],
      '2027-01-01': [item(4), item(5, { type: 'sessionContent' })],
      '2027-01-02': [item(6)],
    };
    expect(homeworkProgress(homeworks, today)).toEqual({ done: 1, total: 2 });
  });

  it('trouve le premier contrôle à venir, quel que soit l’ordre des jours', () => {
    const homeworks: EdpHomeworks = {
      '2027-01-10': [item(1, { isInterrogation: true })],
      '2026-12-20': [item(2, { isInterrogation: true })],
      '2026-12-29': [item(3), item(4, { isInterrogation: true, subject: 'ANGLAIS' })],
    };
    expect(nextExam(homeworks, today)).toEqual({
      id: 4,
      date: '2026-12-29',
      subject: 'ANGLAIS',
      days: 3,
    });
    expect(nextExam({}, today)).toBeNull();
  });
});
