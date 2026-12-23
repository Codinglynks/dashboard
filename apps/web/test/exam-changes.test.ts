import { describe, expect, it } from 'vitest';
import type { RevisionPlan } from '@panel/shared';
import { changeText, followExams, type UpcomingHomework } from '../src/panel/revision/exam-changes';

const TODAY = '2027-01-04';
const plan = (over: Partial<RevisionPlan> = {}): RevisionPlan => ({
  id: 'p',
  homeworkRef: '1201:9107',
  subject: 'MATHEMATIQUES',
  examDate: '2027-01-12',
  dismissedChange: null,
  ...over,
});
const homework = (idDevoir: number, matiere = 'MATHEMATIQUES', interrogation = true) => ({
  idDevoir,
  matiere,
  interrogation,
});
const list = (
  days: UpcomingHomework['days'],
  over: Partial<UpcomingHomework> = {},
): UpcomingHomework => ({ studentId: 1201, school: 'ecoledirecte', until: null, days, ...over });
const FRENCH = { '2027-01-06': [homework(1, 'FRANCAIS', false)] };
const changeOf = (upcoming: UpcomingHomework | null, plans = [plan()]) =>
  followExams(plans, upcoming, TODAY).changes.get('p');

describe('contrôle déplacé ou annulé', () => {
  it('ne signale rien tant que le contrôle est à sa date', () => {
    expect(changeOf(list({ '2027-01-12': [homework(9107)] }))).toBeUndefined();
    // Devenu un simple devoir : il est toujours là.
    const plain = homework(9107, 'MATHEMATIQUES', false);
    expect(changeOf(list({ '2027-01-12': [plain] }))).toBeUndefined();
  });

  it('même devoir à une autre date : déplacé', () => {
    const change = changeOf(list({ '2027-01-14': [homework(9107)] }));
    expect(change).toEqual({
      kind: 'moved',
      sure: true,
      exam: { ref: '1201:9107', date: '2027-01-14', subject: 'MATHEMATIQUES' },
      key: '1201:9107@2027-01-14',
    });
    expect(changeText(change!, '2027-01-12')).toBe(
      'Le contrôle du mardi 12 janvier est déplacé au jeudi 14 janvier.',
    );
    // Même si la première date est passée.
    expect(
      changeOf(list({ '2027-01-14': [homework(9107)] }), [plan({ examDate: '2027-01-03' })]),
    ).toMatchObject({ kind: 'moved' });
  });

  it('disparu, avec un autre contrôle de la même matière : semble déplacé, au plus proche', () => {
    const change = changeOf(
      list({
        '2027-01-07': [homework(4, 'MATHEMATIQUES', false)],
        '2027-01-13': [homework(2, 'FRANCAIS')],
        '2027-01-15': [homework(3, 'Mathématiques')],
        '2027-01-29': [homework(5)],
      }),
    );
    expect(change).toMatchObject({ kind: 'moved', sure: false, exam: { ref: '1201:3' } });
    expect(changeText(change!, '2027-01-12')).toContain('semble déplacé au vendredi 15 janvier');
  });

  it('disparu sans équivalent : semble annulé', () => {
    expect(changeOf(list(FRENCH))).toEqual({ kind: 'cancelled', key: 'cancelled' });
    // L'autre contrôle de la matière a déjà son plan : ce n'est pas celui-ci déplacé.
    const other = plan({ id: 'q', homeworkRef: '1201:9200', examDate: '2027-01-20' });
    expect(changeOf(list({ '2027-01-20': [homework(9200)] }), [plan(), other])).toMatchObject({
      kind: 'cancelled',
    });
  });

  it('ne conclut rien sans liste sûre, pour un autre élève ou une autre école', () => {
    expect(changeOf(null)).toBeUndefined();
    expect(changeOf(list({}))).toBeUndefined();
    expect(changeOf(list({ '2027-01-06': [] }))).toBeUndefined();
    expect(changeOf(list(FRENCH, { studentId: 120 }))).toBeUndefined();
    expect(changeOf(list(FRENCH, { school: 'pronote' }))).toBeUndefined();
  });

  it('ne conclut rien pour un contrôle passé, du jour, ou au-delà des jours reçus', () => {
    expect(changeOf(list(FRENCH), [plan({ examDate: '2027-01-02' })])).toBeUndefined();
    expect(changeOf(list(FRENCH), [plan({ examDate: TODAY })])).toBeUndefined();
    const until = { until: '2027-01-11' };
    expect(changeOf(list(FRENCH, until))).toBeUndefined();
    expect(changeOf(list(FRENCH, { until: '2027-01-12' }))).toMatchObject({ kind: 'cancelled' });
  });

  it('énoncé modifié dans Pronote (autre identifiant, même jour) : le plan suit sans rien demander', () => {
    const pronote = plan({ homeworkRef: 'pronote:12:55' });
    const upcoming = list(
      { '2027-01-12': [homework(77)], '2027-01-15': [homework(78)] },
      { studentId: 12, school: 'pronote' },
    );
    const { plans, changes } = followExams([pronote], upcoming, TODAY);
    expect(plans).toEqual([{ ...pronote, homeworkRef: 'pronote:12:77' }]);
    expect(changes.size).toBe(0);
  });

  it('« Garder le plan tel quel » vaut pour ce changement, pas pour le suivant', () => {
    const kept = [plan({ dismissedChange: '1201:9107@2027-01-14' })];
    expect(changeOf(list({ '2027-01-14': [homework(9107)] }), kept)).toBeUndefined();
    expect(changeOf(list({ '2027-01-18': [homework(9107)] }), kept)).toMatchObject({
      key: '1201:9107@2027-01-18',
    });
    expect(changeOf(list(FRENCH), [plan({ dismissedChange: 'cancelled' })])).toBeUndefined();
  });

  it('deux plans de la même matière ne suivent pas le même contrôle', () => {
    const second = plan({ id: 'q', homeworkRef: '1201:9108', examDate: '2027-01-19' });
    const { changes } = followExams([plan(), second], list({ '2027-01-15': [homework(3)] }), TODAY);
    expect([...changes.values()].map((c) => c.kind).sort()).toEqual(['cancelled', 'moved']);
  });
});
