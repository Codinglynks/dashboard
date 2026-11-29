import { describe, expect, it } from 'vitest';
import type { EdGradeInfo } from '@panel/shared';
import {
  EDP_ACCOUNT,
  normalizeLiveGrades,
  periodForDate,
  periodsOf,
  toEdRawWithPeriods,
} from '../src/edp/adapter';
import { createGradesStore } from '../src/vendor/edp/gradesStore';

const PERIODES = [
  { codePeriode: 'A001', periode: '1er Trimestre', dateDebut: '2026-09-01', dateFin: '2026-11-30' },
  {
    codePeriode: 'A002',
    periode: '2ème Trimestre',
    dateDebut: '2026-12-01',
    dateFin: '2027-03-06',
  },
  {
    codePeriode: 'A999Z',
    periode: 'Année',
    dateDebut: '2026-09-01',
    dateFin: '2027-07-04',
    annuel: true,
  },
  {
    codePeriode: 'X',
    periode: 'Examen blanc',
    dateDebut: '2026-10-01',
    dateFin: '2026-10-02',
    examenBlanc: true,
  },
];

function grade(p: Partial<EdGradeInfo> & Pick<EdGradeInfo, 'ref' | 'subject'>): EdGradeInfo {
  return {
    title: null,
    date: '2026-10-05',
    value: '12',
    outOf: '20',
    coef: '1',
    classAvg: null,
    ...p,
  };
}

describe('périodes réelles', () => {
  it('ne garde que les trimestres / semestres, triés', () => {
    expect(periodsOf({ periodes: [...PERIODES].reverse() }).map((p) => p.code)).toEqual([
      'A001',
      'A002',
    ]);
    expect(periodsOf(null)).toEqual([]);
  });

  it('rattache une date à sa période (ou la plus proche avant)', () => {
    const periods = periodsOf({ periodes: PERIODES });
    expect(periodForDate('2026-10-05', periods)?.code).toBe('A001');
    expect(periodForDate('2026-12-15', periods)?.code).toBe('A002');
    expect(periodForDate('2027-05-01', periods)?.code).toBe('A002');
    expect(periodForDate('2026-08-01', periods)?.code).toBe('A001');
    expect(periodForDate(null, [])).toBeNull();
  });

  it('notes synchronisées → JSON École Directe avec les vraies périodes, triables par EDP', () => {
    const raw = toEdRawWithPeriods(
      [
        grade({ ref: '1', subject: 'Mathématiques', date: '2026-10-05', value: '14' }),
        grade({ ref: '2', subject: 'Mathématiques', date: '2026-12-10', value: '18' }),
      ],
      periodsOf({ periodes: PERIODES }),
    );
    expect(raw.periodes.map((p) => p.codePeriode)).toEqual(['A001', 'A002']);
    expect(raw.notes.map((n) => n.codePeriode)).toEqual(['A001', 'A002']);

    const data: Record<string, unknown> = {};
    const store = createGradesStore(
      (k: string) => data[k],
      (k: string, v: unknown) => {
        data[k] = v;
      },
    );
    store.sortGrades({ [EDP_ACCOUNT]: raw }, EDP_ACCOUNT);
    const sorted = data.sortedGrades as Record<
      string,
      { subjects: Record<string, { average: number }> }
    >;
    expect(sorted.A001?.subjects.MATHEMATIQUES?.average).toBe(14);
    expect(sorted.A002?.subjects.MATHEMATIQUES?.average).toBe(18);
  });

  it('sans période connue : une seule période « Année » (comportement historique)', () => {
    const raw = toEdRawWithPeriods([grade({ ref: '1', subject: 'SVT' })], []);
    expect(raw.periodes).toHaveLength(1);
    expect(raw.notes[0]?.codePeriode).toBe('ANNEE');
  });

  it('réponse en direct : une note de période inconnue est rattachée par sa date', () => {
    const live = normalizeLiveGrades({
      periodes: PERIODES,
      notes: [
        { id: 1, codePeriode: 'A001', date: '2026-10-01' },
        { id: 2, codePeriode: '', date: '2026-12-20' },
        { id: 3, codePeriode: 'SUPPRIMEE', date: '2026-09-20' },
      ],
    });
    expect(live.notes.map((n) => n.codePeriode)).toEqual(['A001', 'A002', 'A001']);
  });
});
