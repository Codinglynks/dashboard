import { describe, expect, it } from 'vitest';
import type { EdGradeInfo } from '@panel/shared';
import { EDP_ACCOUNT, EDP_PERIOD_CODE, toEdRaw } from '../src/edp/adapter';
import {
  goalPeriod,
  goalResult,
  goalSubject,
  planGoal,
  toDisplayedScale,
} from '../src/edp/grade-goals';
import type { AverageGrade } from '../src/edp/grade-goals';
import { createGradesStore } from '../src/vendor/edp/gradesStore';

const grade = (
  value: number | string,
  coef = 1,
  more: { scale?: number; isSignificant?: boolean } = {},
) => ({
  value,
  coef,
  scale: 20,
  isSignificant: true,
  ...more,
});
const goal = (target: number, coef = 1) => ({ target, coef });

describe('note à obtenir au prochain contrôle', () => {
  it('tient compte des coefficients des notes et du prochain contrôle', () => {
    const grades = [grade(14, 2), grade(10, 1)]; // 38 / 3 = 12,67
    // (38 + x) / 4 = 13
    expect(goalResult(grades, goal(13), 20)).toEqual({ status: 'needed', value: 14 });
    // (38 + 3x) / 6 = 13, au centième supérieur
    expect(goalResult(grades, goal(13, 3), 20)).toEqual({ status: 'needed', value: 13.34 });
  });

  it('ignore les notes non significatives, les absences et les compétences', () => {
    const counted = [grade(12), grade(14)];
    const ignored = [
      grade(2, 5, { isSignificant: false }),
      grade('Abs', 2),
      grade('Disp'),
      grade('Comp'),
      grade('N/A'),
    ];
    const expected = goalResult(counted, goal(14), 20);
    expect(expected.status).toBe('needed');
    expect(goalResult([...counted, ...ignored], goal(14), 20)).toEqual(expected);
  });

  it('ramène sur 20 les notes d’un autre barème', () => {
    expect(goalResult([grade(5, 1, { scale: 10 })], goal(12), 20)).toEqual(
      goalResult([grade(10)], goal(12), 20),
    );
  });

  it('sans note, demande l’objectif lui-même', () => {
    expect(goalResult([], goal(15), 20)).toEqual({ status: 'needed', value: 15 });
    expect(goalResult([grade('Abs', 2)], goal(15, 4), 20)).toEqual({ status: 'needed', value: 15 });
  });

  it('dit quand l’objectif est atteint, y compris tout juste', () => {
    expect(goalResult([grade(16)], goal(15), 20)).toEqual({ status: 'reached' });
    expect(goalResult([grade(15)], goal(15), 20)).toEqual({ status: 'reached' });
    // 14,996 est affiché 15
    expect(goalResult([grade(14.996)], goal(15), 20)).toEqual({ status: 'reached' });
  });

  it('dit quand un seul contrôle ne suffit pas, sans dépasser le barème', () => {
    const grades = [grade(8, 3)];
    expect(goalResult(grades, goal(12), 20)).toEqual({ status: 'impossible' });
    // (24 + 20) / 4 = 11 : tout juste possible
    expect(goalResult(grades, goal(11), 20)).toEqual({ status: 'needed', value: 20 });
    // 20 donne 14,998, affiché 15 : possible, et la note reste dans le barème.
    expect(goalResult([grade(9.996)], goal(15), 20)).toEqual({ status: 'needed', value: 20 });
    // Un contrôle plus lourd rend l’objectif possible.
    expect(goalResult(grades, goal(12, 3), 20)).toMatchObject({ status: 'needed' });
  });

  it('suit la règle d’EDP quand toutes les notes ont un coefficient nul', () => {
    expect(goalResult([grade(10, 0), grade(12, 0)], goal(11), 20)).toEqual({ status: 'reached' });
    // Dès qu’une note a un coefficient, les autres ne comptent plus.
    expect(goalResult([grade(10, 0), grade(12, 0)], goal(14), 20)).toEqual({
      status: 'needed',
      value: 14,
    });
  });

  it('n’annonce rien quand la moyenne est incalculable', () => {
    expect(goalResult([{ value: 12, coef: 'N/A', scale: 20 }], goal(14), 20)).toEqual({
      status: 'unknown',
    });
  });

  it('donne la note dans le barème choisi', () => {
    // Objectif 7,5/10 = 15/20
    expect(goalResult([grade(14)], goal(15), 10)).toEqual({ status: 'needed', value: 8 });
    expect(goalResult([], goal(15), 100)).toEqual({ status: 'needed', value: 75 });
    // 11/15 n'est pas un nombre rond sur 20.
    const target = (11 * 20) / 15;
    expect(toDisplayedScale(target, 15)).toBe(11);
    expect(goalResult([grade(11, 1, { scale: 15 })], goal(target), 15)).toEqual({
      status: 'reached',
    });
  });

  it('annonce une note du barème, suffisante sur la page, et jamais trop haute', () => {
    const samples = [
      [grade(15.5, 2), grade(17), grade(13, 3)],
      [grade(7.25, 0.5), grade(11, 1.5), grade(6, 1, { scale: 10 })],
      [grade(12, 2), grade(14), grade(11.5, 3)],
    ];
    const exactAverage = (grades: ReturnType<typeof grade>[]) =>
      grades.reduce((sum, g) => sum + ((Number(g.value) * 20) / g.scale) * g.coef, 0) /
      grades.reduce((sum, g) => sum + g.coef, 0);
    let checked = 0;
    for (const grades of samples)
      for (const scale of [5, 10, 20, 100])
        for (const coef of [0.1, 1, 2.5, 10])
          for (let target = 1; target <= 20; target += 0.37) {
            const result = goalResult(grades, { target, coef }, scale);
            if (result.status !== 'needed') continue;
            checked++;
            expect(result.value).toBeGreaterThan(0);
            expect(result.value).toBeLessThanOrEqual(scale);
            const after = (value: number) => [...grades, grade(value, coef, { scale })];
            expect(goalResult(after(result.value), { target, coef }, scale).status).toBe('reached');
            // Un centième de moins ne suffit plus, en valeur exacte ou sur la page.
            const less = after(Math.round(result.value * 100 - 1) / 100);
            expect(
              exactAverage(less) < target ||
                goalResult(less, { target, coef }, scale).status !== 'reached',
            ).toBe(true);
          }
    expect(checked).toBeGreaterThan(100);
  });
});

describe('objectif réparti sur plusieurs contrôles', () => {
  const french = [grade(12, 2), grade(14), grade(11.5, 3)]; // 72,5 / 6 = 12,08
  const plan = (target: number, maxGrade = 18, more: { tests?: number; coef?: number } = {}) =>
    planGoal(french, { target, coef: 1, ...more }, 20, maxGrade);

  it('garde un seul contrôle quand la note reste accessible', () => {
    expect(plan(12.5)).toEqual({ status: 'needed', value: 15, tests: 1 });
    expect(plan(12)).toEqual({ status: 'reached', tests: 1 });
  });

  it('répartit un objectif impossible, ou trop difficile, sur le moins de contrôles possible', () => {
    // Un contrôle : impossible ; deux : 19,75, trop difficile ; trois : (14 × 9 − 72,5) / 3
    expect(plan(14)).toEqual({ status: 'needed', value: 17.84, tests: 3 });
    // Un contrôle : (13 × 7 − 72,5) = 18,5, possible mais trop difficile
    expect(plan(13)).toEqual({ status: 'needed', value: 15.75, tests: 2 });
    expect(plan(13, 19)).toEqual({ status: 'needed', value: 18.5, tests: 1 });
    expect(plan(14, 16)).toEqual({ status: 'needed', value: 15.92, tests: 6 });
  });

  it('répartit un objectif au-dessus du seuil seulement s’il est impossible', () => {
    const good = [grade(18.4)];
    const at = (target: number, maxGrade = 18) => planGoal(good, { target, coef: 1 }, 20, maxGrade);
    expect(at(19)).toEqual({ status: 'needed', value: 19.6, tests: 1 });
    expect(at(19.5)).toEqual({ status: 'needed', value: 19.87, tests: 3 });
    expect(planGoal([], { target: 18, coef: 1 }, 20, 18)).toEqual({
      status: 'needed',
      value: 18,
      tests: 1,
    });
  });

  it('respecte le nombre de contrôles fixé à la main', () => {
    expect(plan(14, 18, { tests: 5 })).toEqual({ status: 'needed', value: 16.3, tests: 5 });
    expect(plan(14, 18, { tests: 2 })).toEqual({ status: 'needed', value: 19.75, tests: 2 });
    expect(plan(14, 18, { tests: 1 })).toEqual({ status: 'impossible', tests: 1 });
  });

  it('s’arrête à 10 contrôles', () => {
    expect(plan(18)).toEqual({ status: 'impossible', tests: 10 });
    expect(plan(17.5)).toMatchObject({ status: 'impossible', tests: 10 });
    // Possible, mais encore au-dessus du seuil : la répartition la plus accessible.
    expect(plan(16)).toEqual({ status: 'needed', value: 18.35, tests: 10 });
    expect(plan(18, 18, { tests: 20 })).toMatchObject({ status: 'needed', tests: 20 });
  });

  it('tient compte du coefficient et du barème choisi', () => {
    expect(plan(14, 18, { coef: 2 })).toEqual({ status: 'needed', value: 16.88, tests: 2 });
    expect(planGoal(french, { target: 14, coef: 1 }, 10, 18)).toEqual({
      status: 'needed',
      value: 8.92,
      tests: 3,
    });
  });

  it('obtenir cette note à chaque contrôle atteint l’objectif, avec un contrôle de moins il manque', () => {
    for (const coef of [0.1, 0.5, 1, 3])
      for (let target = 12.5; target < 18; target += 0.31) {
        const result = plan(target, 18, { coef });
        if (result.status !== 'needed') continue;
        const next = Array.from({ length: result.tests }, () => grade(result.value, coef));
        const after = (tests: AverageGrade[]) =>
          goalResult([...french, ...tests], goal(target, coef), 20).status;
        expect(after(next)).toBe('reached');
        if (result.tests > 1) {
          const less = plan(target, 18, { coef, tests: result.tests - 1 });
          expect(
            less.status === 'impossible' || (less.status === 'needed' && less.value > 18),
          ).toBe(true);
        }
      }
  });
});

describe('objectif et simulation de notes d’EDP', () => {
  type Sorted = Record<
    string,
    {
      startDate: Date;
      subjects: Record<string, { name: string; average: number; grades: AverageGrade[] }>;
    }
  >;

  it('simuler la note annoncée donne l’objectif sur la page', () => {
    const data: Record<string, unknown> = {};
    const store = createGradesStore(
      (key: string) => data[key],
      (key: string, value: unknown) => {
        data[key] = value;
      },
    );
    const info = (ref: string, value: string, coef: string): EdGradeInfo => ({
      ref,
      subject: 'Mathématiques',
      title: null,
      date: '2026-10-05',
      value,
      outOf: '20',
      coef,
      classAvg: null,
    });
    const raw = toEdRaw([info('1', '15,5', '2'), info('2', '17', '1'), info('3', '13', '3')]);
    store.sortGrades({ [EDP_ACCOUNT]: raw }, EDP_ACCOUNT);
    const maths = () => (data.sortedGrades as Sorted)[EDP_PERIOD_CODE]!.subjects.MATHEMATIQUES!;

    const before = goalResult(maths().grades, goal(15, 2), 20);
    if (before.status !== 'needed') throw new Error(before.status);
    store.addNewGrade({
      value: before.value,
      coef: 2,
      scale: 20,
      name: '',
      type: '',
      subjectKey: 'MATHEMATIQUES',
      periodKey: EDP_PERIOD_CODE,
    });
    expect(maths().average).toBe(15);
    expect(goalResult(maths().grades, goal(15, 2), 20)).toEqual({ status: 'reached' });
  });
});

describe('clés d’un objectif', () => {
  it('donne la même matière en direct et avec les notes synchronisées', () => {
    expect(goalSubject({ MATHS: { name: 'MATHEMATIQUES' } }, 'MATHS')).toBe('MATHEMATIQUES');
    expect(goalSubject({ MATHEMATIQUES: { name: 'Mathématiques' } }, 'MATHEMATIQUES')).toBe(
      'MATHEMATIQUES',
    );
  });

  it('départage deux matières de même nom, sans compter les catégories', () => {
    const subjects = {
      category0: { name: 'LANGUES', isCategory: true },
      LAN: { name: 'LANGUES' },
      OPT1: { name: 'OPTION' },
      OPT2: { name: 'OPTION' },
    };
    expect(goalSubject(subjects, 'LAN')).toBe('LANGUES');
    expect(goalSubject(subjects, 'OPT1')).not.toBe(goalSubject(subjects, 'OPT2'));
  });

  it('sépare les trimestres et les années scolaires', () => {
    expect(goalPeriod(new Date(2026, 8, 1), 'A001')).toBe('2026:A001');
    expect(goalPeriod(new Date(2027, 2, 7), 'A003')).toBe('2026:A003');
    expect(goalPeriod(new Date(2027, 8, 1), 'A001')).toBe('2027:A001');
  });
});
