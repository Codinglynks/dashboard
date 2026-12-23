import { describe, expect, it } from 'vitest';
import {
  DAY_PHRASES,
  dayMood,
  GRADE_PHRASES,
  gradeMood,
  pickPhrase,
  STREAK_PHRASES,
  streakMood,
} from '../src/edp/encouragement-phrases';
import type { EdpGrade } from '../src/edp/encouragement-phrases';

const grade = (partial: Partial<EdpGrade>): EdpGrade => ({
  id: '1',
  value: 12,
  scale: 20,
  badges: [],
  isReal: true,
  ...partial,
});

describe('gradeMood', () => {
  it('retient le badge le plus remarquable', () => {
    expect(gradeMood(grade({ badges: ['greatStudent', 'stonks', 'star'] }))).toBe('star');
    expect(gradeMood(grade({ badges: ['greatStudent', 'stonks', 'keepOnFire'] }))).toBe('stonks');
  });

  it('distingue une note correcte d’une note basse, quel que soit le barème', () => {
    expect(gradeMood(grade({ value: 5, scale: 10 }))).toBe('correct');
    expect(gradeMood(grade({ value: 9.5 }))).toBe('low');
  });

  it('ne dit rien d’une note simulée ou sans valeur chiffrée', () => {
    expect(gradeMood(grade({ isReal: false }))).toBeNull();
    expect(gradeMood(grade({ value: 'Abs' }))).toBeNull();
    expect(gradeMood(grade({ value: 'Comp' }))).toBeNull();
  });
});

describe('streakMood', () => {
  const open = { hasGrades: true, isOver: false };

  it('suit la progression de la streak', () => {
    expect(streakMood(0, 0, open)).toBe('zero');
    expect(streakMood(0, 4, open)).toBe('lost');
    expect(streakMood(2, 2, open)).toBe('start');
    expect(streakMood(4, 8, open)).toBe('growing');
    expect(streakMood(7, 8, open)).toBe('hot');
    expect(streakMood(12, 15, open)).toBe('blazing');
    expect(streakMood(8, 8, open)).toBe('record');
  });

  it('traite à part une période sans note ou terminée', () => {
    expect(streakMood(0, 0, { hasGrades: false, isOver: false })).toBe('empty');
    expect(streakMood(5, 5, { hasGrades: true, isOver: true })).toBe('over');
  });
});

describe('dayMood', () => {
  it('dépend du jour et des évaluations', () => {
    expect(dayMood([{}], '2026-12-30', '2026-12-31')).toBeNull();
    expect(dayMood([{}], '2026-12-31', '2026-12-31')).toBe('today');
    expect(dayMood([{}], '2027-01-01', '2026-12-31')).toBe('tomorrow');
    expect(dayMood([{}], '2027-01-02', '2026-12-31')).toBe('later');
    expect(dayMood([{}, { isInterrogation: true }], '2027-01-01', '2026-12-31')).toBe('exam');
  });
});

describe('pickPhrase', () => {
  it('garde la même phrase toute la journée, puis varie', () => {
    const days = Array.from({ length: 30 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
    const picked = days.map((d) => pickPhrase(GRADE_PHRASES.low, '42', d));
    expect(picked).toEqual(days.map((d) => pickPhrase(GRADE_PHRASES.low, '42', d)));
    expect(new Set(picked).size).toBeGreaterThan(3);
  });

  it('n’a aucune phrase en double', () => {
    const all = [GRADE_PHRASES, STREAK_PHRASES, DAY_PHRASES].flatMap((g) =>
      Object.values(g).flat(),
    );
    expect(new Set(all).size).toBe(all.length);
  });
});
