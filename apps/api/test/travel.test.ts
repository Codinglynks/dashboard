import { describe, expect, it } from 'vitest';
import { computeTravel, samePlace } from '../src/services/travel';

const at = (time: string, day = '2027-01-11') => `${day}T${time}:00+01:00`;
const event = (start: string, end: string, location: string | null, day?: string) => ({
  start: at(start, day),
  end: at(end, day),
  allDay: false,
  location,
});
const course = (start: string, end: string) => ({
  start: Date.parse(at(start)),
  end: Date.parse(at(end)),
});
const hour = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  hour: '2-digit',
  minute: '2-digit',
});
const trips = (
  events: ReturnType<typeof event>[],
  courses: ReturnType<typeof course>[] = [],
  minutes = 30,
) =>
  computeTravel({ events, courses, minutes, timezone: 'Europe/Paris' }).map(
    (t) => `${hour.format(t.start)}-${hour.format(t.end)} ${t.from ?? '·'} > ${t.to ?? '·'}`,
  );

describe('temps de trajet', () => {
  it('aller et retour autour d’un événement', () => {
    expect(trips([event('14:00', '16:00', 'Gymnase')])).toEqual([
      '13:30-14:00 · > Gymnase',
      '16:00-16:30 Gymnase > ·',
    ]);
  });

  it('un seul trajet entre deux lieux, raccourci si le temps manque', () => {
    expect(
      trips([
        event('10:00', '11:00', 'A'),
        event('14:00', '15:00', 'B'),
        event('15:10', '16:00', 'C'),
      ]),
    ).toEqual(['09:30-10:00 · > A', '13:30-14:00 A > B', '15:00-15:10 B > C', '16:00-16:30 C > ·']);
  });

  it('aucun entre deux événements au même endroit', () => {
    expect(
      trips([
        event('10:00', '11:00', 'Gymnase'),
        event('12:00', '13:00', 'gymnase, 3 rue des Lilas'),
      ]),
    ).toHaveLength(2);
  });

  it('un cours compte comme un autre lieu ; recopié dans Google Agenda, il ne demande rien', () => {
    const day = [course('08:00', '10:00'), course('15:00', '17:00')];
    expect(trips([event('11:00', '12:00', 'Dentiste')], day)).toEqual([
      '10:30-11:00 · > Dentiste',
      '14:30-15:00 Dentiste > ·',
    ]);
    expect(trips([event('08:00', '10:00', 'Lycée Hugo')], day)).toEqual([]);
  });

  it('ignore les événements sans lieu, les visios et les salles', () => {
    for (const place of [null, ' ', 'https://meet.google.com/abc', 'En ligne', 'Salle 204'])
      expect(trips([event('10:00', '11:00', place)])).toEqual([]);
    expect(trips([event('10:00', '11:00', 'Salle Pleyel')])).toHaveLength(2);
    expect(trips([event('10:00', '11:00', 'Gymnase')], [], 0)).toEqual([]);
  });

  it('un retour chaque soir, même si l’on revient au même endroit le lendemain', () => {
    expect(
      trips([event('10:00', '11:00', 'A'), event('10:00', '11:00', 'A', '2027-01-12')]),
    ).toHaveLength(4);
  });

  it('compare les lieux sans les accents ni la casse', () => {
    expect(samePlace('Théâtre  Municipal', 'theatre municipal')).toBe(true);
    expect(samePlace('12 rue X, Paris', '12 rue X, Lyon')).toBe(false);
  });
});
