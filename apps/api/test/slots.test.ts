import { describe, expect, it } from 'vitest';
import { addDays, localDateStr, weekdayOf, zonedToUtcMs } from '../src/lib/time';
import {
  busyCourses,
  computeFreeSlots,
  mergeIntervals,
  subtractIntervals,
  type SlotRules,
} from '../src/services/slots';

const rules: SlotRules = {
  timezone: 'Europe/Paris',
  dayStart: '08:00',
  dayEnd: '19:00',
  breaks: [{ start: '12:00', end: '13:30' }],
  excludedDays: [],
  minSlotMinutes: 30,
};

const z = (s: string) => Date.parse(s);
const fmt = (slots: { start: number; end: number }[]) =>
  slots.map(
    (s) =>
      `${new Date(s.start).toISOString().slice(0, 16)}→${new Date(s.end).toISOString().slice(11, 16)}`,
  );

describe('fuseaux horaires', () => {
  it('convertit une heure murale Paris en UTC (hiver et été)', () => {
    expect(new Date(zonedToUtcMs('2026-03-02', '08:00', 'Europe/Paris')).toISOString()).toBe(
      '2026-03-02T07:00:00.000Z',
    );
    expect(new Date(zonedToUtcMs('2026-07-01', '08:00', 'Europe/Paris')).toISOString()).toBe(
      '2026-07-01T06:00:00.000Z',
    );
    expect(new Date(zonedToUtcMs('2026-03-02', '08:00', 'America/New_York')).toISOString()).toBe(
      '2026-03-02T13:00:00.000Z',
    );
  });
  it('gère le passage à l’heure d’été (29 mars 2026)', () => {
    expect(new Date(zonedToUtcMs('2026-03-28', '08:00', 'Europe/Paris')).toISOString()).toBe(
      '2026-03-28T07:00:00.000Z',
    );
    expect(new Date(zonedToUtcMs('2026-03-30', '08:00', 'Europe/Paris')).toISOString()).toBe(
      '2026-03-30T06:00:00.000Z',
    );
  });
  it('calcule la date locale et le jour de semaine', () => {
    expect(localDateStr(z('2026-03-02T23:30:00Z'), 'Europe/Paris')).toBe('2026-03-03');
    expect(weekdayOf('2026-03-02')).toBe(1); // lundi
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });
});

describe('intervalles', () => {
  it('fusionne et soustrait', () => {
    expect(
      mergeIntervals([
        { start: 5, end: 8 },
        { start: 1, end: 3 },
        { start: 2, end: 4 },
      ]),
    ).toEqual([
      { start: 1, end: 4 },
      { start: 5, end: 8 },
    ]);
    expect(
      subtractIntervals({ start: 0, end: 10 }, [
        { start: 2, end: 3 },
        { start: 8, end: 12 },
      ]),
    ).toEqual([
      { start: 0, end: 2 },
      { start: 3, end: 8 },
    ]);
  });
});

describe('computeFreeSlots', () => {
  const dayFrom = z('2026-03-02T00:00:00Z');
  const dayTo = z('2026-03-03T00:00:00Z');

  it('découpe la journée autour de la pause déjeuner', () => {
    const slots = computeFreeSlots({ from: dayFrom, to: dayTo, busy: [], rules });
    expect(fmt(slots)).toEqual(['2026-03-02T07:00→11:00', '2026-03-02T12:30→18:00']);
  });

  it('retire les plages occupées et fusionne celles qui se chevauchent', () => {
    const busy = [
      { start: z('2026-03-02T09:00:00Z'), end: z('2026-03-02T09:45:00Z') },
      { start: z('2026-03-02T09:30:00Z'), end: z('2026-03-02T10:00:00Z') },
      { start: z('2026-03-02T14:00:00Z'), end: z('2026-03-02T15:00:00Z') },
    ];
    const slots = computeFreeSlots({ from: dayFrom, to: dayTo, busy, rules });
    expect(fmt(slots)).toEqual([
      '2026-03-02T07:00→09:00',
      '2026-03-02T10:00→11:00',
      '2026-03-02T12:30→14:00',
      '2026-03-02T15:00→18:00',
    ]);
  });

  it('applique la durée minimale d’un créneau', () => {
    const busy = [{ start: z('2026-03-02T09:00:00Z'), end: z('2026-03-02T10:00:00Z') }];
    const slots = computeFreeSlots({
      from: dayFrom,
      to: dayTo,
      busy,
      rules: { ...rules, minSlotMinutes: 90 },
    });
    // 10:00→11:00 (60 min) est écarté
    expect(fmt(slots)).toEqual(['2026-03-02T07:00→09:00', '2026-03-02T12:30→18:00']);
  });

  it('ignore les jours exclus (dimanche)', () => {
    const slots = computeFreeSlots({
      from: z('2026-03-01T00:00:00Z'),
      to: z('2026-03-03T00:00:00Z'),
      busy: [],
      rules: { ...rules, excludedDays: [0] },
    });
    expect(slots.every((s) => new Date(s.start).toISOString().startsWith('2026-03-02'))).toBe(true);
    expect(slots).toHaveLength(2);
  });

  it('ne renvoie rien en dehors des heures de journée et coupe au début demandé', () => {
    const slots = computeFreeSlots({
      from: z('2026-03-02T09:30:00Z'),
      to: z('2026-03-02T10:00:00Z'),
      busy: [],
      rules,
    });
    expect(fmt(slots)).toEqual(['2026-03-02T09:30→10:00']);
    expect(
      computeFreeSlots({
        from: z('2026-03-02T19:00:00Z'),
        to: z('2026-03-02T23:00:00Z'),
        busy: [],
        rules,
      }),
    ).toEqual([]);
    expect(computeFreeSlots({ from: dayTo, to: dayFrom, busy: [], rules })).toEqual([]);
  });

  it('respecte le fuseau de l’utilisateur (New York)', () => {
    const ny: SlotRules = { ...rules, timezone: 'America/New_York', breaks: [] };
    const slots = computeFreeSlots({
      from: z('2026-03-02T00:00:00Z'),
      to: z('2026-03-03T00:00:00Z'),
      busy: [],
      rules: ny,
    });
    // 08:00–19:00 à New York (UTC-5) = 13:00Z–24:00Z
    expect(fmt(slots)).toEqual(['2026-03-02T13:00→00:00']);
  });

  it('traverse un changement d’heure sans décalage', () => {
    const slots = computeFreeSlots({
      from: z('2026-03-27T12:00:00Z'),
      to: z('2026-03-31T00:00:00Z'),
      busy: [],
      rules: { ...rules, breaks: [], excludedDays: [0, 6] },
    });
    // vendredi 27 (UTC+1) puis lundi 30 (UTC+2)
    expect(fmt(slots)).toEqual(['2026-03-27T12:00→18:00', '2026-03-30T06:00→17:00']);
  });

  it('plusieurs jours : une série de créneaux par jour ouvré', () => {
    const slots = computeFreeSlots({
      from: z('2026-03-02T00:00:00Z'),
      to: z('2026-03-06T00:00:00Z'),
      busy: [],
      rules,
    });
    expect(slots).toHaveLength(8); // lun → jeu : 4 jours × 2 créneaux
  });
});

describe('déjeuner personnel', () => {
  const day = { from: Date.UTC(2025, 0, 8, 6), to: Date.UTC(2025, 0, 8, 20) };
  it('retire le déjeuner quand il est activé', () => {
    const slots = computeFreeSlots({
      ...day,
      busy: [],
      rules: { ...rules, breaks: [], lunchEnabled: true, lunchStart: '12:00', lunchEnd: '14:00' },
    });
    expect(slots).toHaveLength(2);
  });
  it('garde la journée entière quand il est désactivé', () => {
    const slots = computeFreeSlots({
      ...day,
      busy: [],
      rules: { ...rules, breaks: [], lunchEnabled: false, lunchStart: '12:00', lunchEnd: '14:00' },
    });
    expect(slots).toHaveLength(1);
  });
});

describe('cours de l’emploi du temps', () => {
  const course = (day: string, start: string, end: string, extra: object = {}) => ({
    typeCours: 'COURS',
    matiere: 'MATHEMATIQUES',
    start_date: `${day} ${start}`,
    end_date: `${day} ${end}`,
    isAnnule: false,
    ...extra,
  });
  const free = (day: string, courses: object[], next = addDays(day, 1)) =>
    fmt(
      computeFreeSlots({
        from: zonedToUtcMs(day, '00:00', 'Europe/Paris'),
        to: zonedToUtcMs(next, '00:00', 'Europe/Paris'),
        busy: busyCourses(courses as Record<string, unknown>[], 'Europe/Paris'),
        rules,
      }),
    );
  const DAY = '2026-03-02';

  it('retire les cours, avec les pauses des réglages', () => {
    expect(free(DAY, [course(DAY, '08:00', '10:00'), course(DAY, '14:00', '16:00')])).toEqual([
      '2026-03-02T09:00→11:00',
      '2026-03-02T12:30→13:00',
      '2026-03-02T15:00→18:00',
    ]);
  });

  it('un cours annulé libère son créneau, quelle que soit la forme de l’indicateur', () => {
    for (const isAnnule of [true, 1, '1', 'true'])
      expect(free(DAY, [course(DAY, '08:00', '12:00', { isAnnule })])).toEqual(free(DAY, []));
    for (const isAnnule of [false, 0, '0', undefined])
      expect(free(DAY, [course(DAY, '08:00', '12:00', { isAnnule })])).toHaveLength(1);
  });

  it('un cours annulé remplacé par un autre reste occupé', () => {
    const cancelled = course(DAY, '08:00', '12:00', { isAnnule: true });
    const replacement = course(DAY, '08:00', '10:00', { isModifie: true });
    expect(free(DAY, [cancelled, replacement])[0]).toBe('2026-03-02T09:00→11:00');
  });

  it('permanence et congés sont libres, une matière au nom proche ne l’est pas', () => {
    for (const extra of [
      { typeCours: 'PERMANENCE' },
      { typeCours: 'CONGE' },
      { matiere: 'PERMANENCE' },
      { matiere: '', text: 'Permanence' },
      { matiere: 'Congés' },
    ])
      expect(busyCourses([course(DAY, '08:00', '12:00', extra)], 'Europe/Paris')).toEqual([]);
    for (const matiere of ['PERMACULTURE', 'ETUDE DIRIGEE', ''])
      expect(
        busyCourses([course(DAY, '08:00', '12:00', { matiere })], 'Europe/Paris'),
      ).toHaveLength(1);
  });

  it('cours qui se chevauchent, se suivent ou sont imbriqués : aucune minute en double', () => {
    expect(
      free(DAY, [
        course(DAY, '09:30', '11:00'),
        course(DAY, '08:00', '10:00'),
        course(DAY, '08:30', '09:00'),
        course(DAY, '11:00', '11:45'),
      ]),
    ).toEqual(['2026-03-02T12:30→18:00']);
  });

  it('ignore les cours sans horaire exploitable', () => {
    expect(busyCourses([{}, { start_date: DAY, end_date: null }], 'Europe/Paris')).toEqual([]);
    // Fin avant le début : sans effet sur le calcul.
    expect(free(DAY, [course(DAY, '10:00', '09:00')])).toEqual(free(DAY, []));
  });

  it('changement d’heure : un cours de 8 h reste à 8 h, en été comme en hiver', () => {
    // Heure d'été le 29 mars 2026, heure d'hiver le 25 octobre 2026 (vendredi puis lundi).
    const at8 = (d: string) => course(d, '08:00', '18:00');
    expect(free('2026-03-27', [at8('2026-03-27')])).toEqual(['2026-03-27T17:00→18:00']);
    expect(free('2026-03-30', [at8('2026-03-30')])).toEqual(['2026-03-30T16:00→17:00']);
    expect(free('2026-10-23', [at8('2026-10-23')])).toEqual(['2026-10-23T16:00→17:00']);
    expect(free('2026-10-26', [at8('2026-10-26')])).toEqual(['2026-10-26T17:00→18:00']);
  });

  it('un cours le jour même du changement d’heure garde sa durée', () => {
    expect(free('2026-03-29', [course('2026-03-29', '01:00', '09:00')])[0]).toBe(
      '2026-03-29T07:00→10:00',
    );
  });
});
