import { describe, expect, it } from 'vitest';
import { computeAverages, toneOf, toScore } from './grades';
import type { EdGradeInfo } from '@panel/shared';

const g = (subject: string, value: string | null, outOf = '20', coef = '1'): EdGradeInfo => ({
  ref: `${subject}-${value}`,
  subject,
  title: null,
  date: '2026-11-01',
  value,
  outOf,
  coef,
  classAvg: null,
});

describe('moyennes', () => {
  it('ramène sur 20 et ignore les notes non numériques', () => {
    expect(toScore('15', '20')).toBe(15);
    expect(toScore('3', '5')).toBe(12);
    expect(toScore('Abs', '20')).toBeNull();
  });

  it('pondère par coefficient et calcule la moyenne générale', () => {
    const { subjects, general } = computeAverages([
      g('Maths', '10', '20', '2'),
      g('Maths', '16', '20', '1'),
      g('Histoire', '12'),
      g('Histoire', 'Abs'),
    ]);
    const maths = subjects.find((s) => s.subject === 'Maths');
    expect(maths?.average).toBeCloseTo(12, 5);
    expect(subjects.find((s) => s.subject === 'Histoire')?.average).toBe(12);
    expect(general).toBeCloseTo(12, 5);
  });

  it('associe une couleur à chaque moyenne', () => {
    expect(toneOf(16)).toBe('very-good');
    expect(toneOf(13.5)).toBe('good');
    expect(toneOf(10)).toBe('average');
    expect(toneOf(8.5)).toBe('bad');
    expect(toneOf(3)).toBe('very-bad');
  });
});
