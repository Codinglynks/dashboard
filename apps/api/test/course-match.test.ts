import { describe, expect, it } from 'vitest';
import { namesSubject } from '../src/services/course-match';
import { cancelledCourses } from '../src/services/slots';

describe('matière dans un titre d’événement', () => {
  it.each([
    ['Maths', 'MATHEMATIQUES'],
    ['Cours de français', 'FRANCAIS'],
    ['Histoire-Géo', 'HISTOIRE-GEOGRAPHIE'],
    ['Géo', 'HISTOIRE-GEOGRAPHIE'],
    ['Anglais (M. Smith)', 'ANGLAIS LV1'],
    ['EPS', 'ED.PHYSIQUE & SPORT.'],
    ['SVT', 'SCIENCES VIE & TERRE'],
    ['Sciences de la vie et de la Terre', 'SVT'],
    ['NSI', 'NUMERIQUE SC.INFORM.'],
    ['Physique', 'PHYSIQUE-CHIMIE'],
  ])('%s = %s', (title, subject) => expect(namesSubject(title, subject)).toBe(true));

  it.each([
    ['Dentiste', 'MATHEMATIQUES'],
    ['Kiné physio', 'PHYSIQUE-CHIMIE'],
    ['Cours de piano', 'ANGLAIS LV1'],
    ['', 'FRANCAIS'],
    ['(sans titre)', 'SCIENCES VIE & TERRE'],
    ['Maths', ''],
  ])('%s ≠ %s', (title, subject) => expect(namesSubject(title, subject)).toBe(false));
});

describe('cours annulés', () => {
  const course = (matiere: string, isAnnule: boolean, start = '08:00', end = '09:00') => ({
    matiere,
    isAnnule,
    start_date: `2027-03-29 ${start}`,
    end_date: `2027-03-29 ${end}`,
  });

  it('après le passage à l’heure d’été', () => {
    expect(cancelledCourses([course('ANGLAIS', true)], 'Europe/Paris')).toEqual([
      {
        subject: 'ANGLAIS',
        start: Date.parse('2027-03-29T06:00:00Z'),
        end: Date.parse('2027-03-29T07:00:00Z'),
      },
    ]);
  });

  it('remplacé par la même matière : maintenu ; par une autre : annulé', () => {
    const cancelled = course('ANGLAIS', true);
    expect(cancelledCourses([cancelled, course('ANGLAIS LV1', false)], 'Europe/Paris')).toEqual([]);
    expect(cancelledCourses([cancelled, course('FRANCAIS', false)], 'Europe/Paris')).toHaveLength(
      1,
    );
  });
});
