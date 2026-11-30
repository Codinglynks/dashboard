import { describe, expect, it } from 'vitest';
import type { EdGradeInfo } from '@panel/shared';
import { EDP_ACCOUNT, subjectCode, toEdRaw } from '../src/edp/adapter';
// Tri et simulation repris d'Ecole Directe Plus (MIT, Magic-Fish, 2024).
import { createGradesStore } from '../src/vendor/edp/gradesStore';

function makeStore() {
  const data: Record<string, unknown> = {};
  const store = createGradesStore(
    (key: string) => data[key],
    (key: string, value: unknown) => {
      data[key] = value;
    },
  );
  return { data, store };
}

function grade(partial: Partial<EdGradeInfo> & Pick<EdGradeInfo, 'ref' | 'subject'>): EdGradeInfo {
  return {
    title: null,
    date: '2026-10-05',
    value: null,
    outOf: '20',
    coef: '1',
    classAvg: null,
    ...partial,
  };
}

describe('subjectCode', () => {
  it('supprime les accents et normalise les espaces', () => {
    expect(subjectCode('Mathématiques')).toBe('MATHEMATIQUES');
    expect(subjectCode('Histoire-Géographie')).toBe('HISTOIRE_GEOGRAPHIE');
  });
});

describe('toEdRaw + tri EDP', () => {
  it('calcule la moyenne pondérée par matière, comme EDP', () => {
    const raw = toEdRaw([
      grade({ ref: '1', subject: 'Mathématiques', value: '14', coef: '2' }),
      grade({ ref: '2', subject: 'Mathématiques', value: '10', coef: '1' }),
    ]);
    const { data, store } = makeStore();
    store.sortGrades({ [EDP_ACCOUNT]: raw }, EDP_ACCOUNT);

    const sorted = data.sortedGrades as Record<
      string,
      { subjects: Record<string, { average: number }>; generalAverage: number }
    >;
    // (14 × 2 + 10 × 1) / 3 = 12,67
    expect(sorted.ANNEE?.subjects.MATHEMATIQUES?.average).toBeCloseTo(12.67, 2);
    expect(sorted.ANNEE?.generalAverage).toBeCloseTo(12.67, 2);
  });

  it('ignore les notes non numériques (absence) dans la moyenne, sans les perdre', () => {
    const raw = toEdRaw([
      grade({ ref: '1', subject: 'Français', value: '12' }),
      grade({ ref: '2', subject: 'Français', value: 'Abs' }),
    ]);
    const { data, store } = makeStore();
    store.sortGrades({ [EDP_ACCOUNT]: raw }, EDP_ACCOUNT);

    const sorted = data.sortedGrades as Record<
      string,
      { subjects: Record<string, { average: number; grades: unknown[] }> }
    >;
    expect(sorted.ANNEE?.subjects.FRANCAIS?.average).toBe(12);
    expect(sorted.ANNEE?.subjects.FRANCAIS?.grades).toHaveLength(2);
  });

  it('remplace une valeur absente par « NE » (non évalué)', () => {
    const raw = toEdRaw([grade({ ref: '1', subject: 'Histoire', value: null })]);
    expect(raw.notes[0]?.valeur).toBe('NE');
  });

  it('ajoute une note de simulation puis la retire', () => {
    const raw = toEdRaw([grade({ ref: '1', subject: 'Anglais', value: '10' })]);
    const { data, store } = makeStore();
    store.sortGrades({ [EDP_ACCOUNT]: raw }, EDP_ACCOUNT);

    store.addNewGrade({
      value: '18',
      coef: 1,
      scale: 20,
      name: 'Simulation',
      type: 'DS',
      subjectKey: 'ANGLAIS',
      periodKey: 'ANNEE',
    });
    const sorted = data.sortedGrades as Record<
      string,
      { subjects: Record<string, { grades: { id: string; isReal: boolean }[]; average: number }> }
    >;
    expect(sorted.ANNEE?.subjects.ANGLAIS?.grades).toHaveLength(2);
    expect(sorted.ANNEE?.subjects.ANGLAIS?.average).toBeCloseTo(14, 2);

    const fake = sorted.ANNEE?.subjects.ANGLAIS?.grades.find((g) => !g.isReal);
    expect(fake).toBeDefined();
    store.deleteFakeGrade(fake!.id, 'ANGLAIS', 'ANNEE');
    const after = data.sortedGrades as typeof sorted;
    expect(after.ANNEE?.subjects.ANGLAIS?.grades).toHaveLength(1);
  });
});

describe('matière exclue du calcul', () => {
  it('retire la matière de la moyenne générale puis la remet', () => {
    const { data, store } = makeStore();
    const raw = toEdRaw([
      grade({ ref: '1', subject: 'Mathématiques', value: '18', coef: '1' }),
      grade({ ref: '2', subject: 'Histoire', value: '8', coef: '1' }),
    ]);
    store.sortGrades({ [EDP_ACCOUNT]: raw }, EDP_ACCOUNT);
    const periods = data.sortedGrades as Record<string, any>;
    const key = Object.keys(periods)[0]!;
    const hist = Object.keys(periods[key].subjects).find((k) => /HIST/i.test(k))!;
    const before = periods[key].generalAverage;
    store.toggleSubjectExcluded(hist, key);
    expect((data.sortedGrades as any)[key].generalAverage).toBe(18);
    store.toggleSubjectExcluded(hist, key);
    expect((data.sortedGrades as any)[key].generalAverage).toBe(before);
  });
});
