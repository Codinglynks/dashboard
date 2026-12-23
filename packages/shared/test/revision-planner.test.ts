import { describe, expect, it } from 'vitest';
import type { BusyTime, RevisionAvailability } from '../src/revision';
import {
  daysBetween,
  proposeRevision,
  revisionSessionProblem,
  revisionTargets,
} from '../src/revision-planner';
import { addDays, localDateStr, zonedToUtcMs } from '../src/time';

const TZ = 'Europe/Paris';
/** Lundi 4 janvier 2027, 7 h à Paris. */
const NOW = Date.parse('2027-01-04T06:00:00Z');
const TODAY = '2027-01-04';

const iso = (date: string, time: string) => new Date(zonedToUtcMs(date, time, TZ)).toISOString();
const range = (date: string, from: string, to: string) => ({
  start: iso(date, from),
  end: iso(date, to),
});
const course = (date: string, from: string, to: string, label = 'MATHS'): BusyTime => ({
  ...range(date, from, to),
  kind: 'course',
  label,
});

/** Tous les jours libres de 8 h à 19 h jusqu'à `until`, sauf ceux de `days` (créneaux donnés). */
function availability(
  until: string,
  days: Record<string, [string, string][]> = {},
  busy: BusyTime[] = [],
): RevisionAvailability {
  const slots = [];
  for (let d = TODAY; d < until; d = addDays(d, 1)) {
    for (const [from, to] of days[d] ?? [['08:00', '19:00']]) slots.push(range(d, from, to));
  }
  return { timezone: TZ, slots, busy, coursesIssue: null, aiLinked: false };
}

/** Séances en heure de Paris : « 05 17:30-18:15 ». */
const paris = (sessions: { start: string; end: string }[]) =>
  sessions.map((s) => {
    const time = (value: string) =>
      new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, timeStyle: 'short' }).format(
        new Date(value),
      );
    return `${localDateStr(Date.parse(s.start), TZ).slice(8)} ${time(s.start)}-${time(s.end)}`;
  });

/** Jours avant le contrôle de chaque séance proposée. */
const offsets = (examDate: string, sessions: { start: string }[]) =>
  sessions.map((s) => daysBetween(localDateStr(Date.parse(s.start), TZ), examDate));

describe('revisionTargets', () => {
  it('vise J-7, J-3 et J-1, resserrés si le contrôle est proche', () => {
    expect(revisionTargets(28, 3)).toEqual([7, 3, 1]);
    expect(revisionTargets(7, 3)).toEqual([7, 3, 1]);
    expect(revisionTargets(6, 3)).toEqual([6, 3, 1]);
    expect(revisionTargets(5, 3)).toEqual([5, 3, 1]);
    expect(revisionTargets(4, 3)).toEqual([4, 2, 1]);
    expect(revisionTargets(3, 3)).toEqual([3, 2, 1]);
    expect(revisionTargets(2, 2)).toEqual([2, 1]);
    expect(revisionTargets(1, 1)).toEqual([1]);
    expect(revisionTargets(0, 3)).toEqual([]);
  });

  it('garde les séances les plus proches du contrôle quand il y en a moins', () => {
    expect(revisionTargets(20, 1)).toEqual([1]);
    expect(revisionTargets(20, 2)).toEqual([3, 1]);
  });

  it('comble les plus longs intervalles depuis J-14', () => {
    expect(revisionTargets(28, 4)).toEqual([14, 7, 3, 1]);
    expect(revisionTargets(28, 5)).toEqual([14, 10, 7, 3, 1]);
    expect(revisionTargets(28, 6)).toEqual([14, 10, 7, 5, 3, 1]);
    // À égalité, l'intervalle le plus proche du contrôle est coupé d'abord.
    expect(revisionTargets(7, 6)).toEqual([7, 5, 4, 3, 2, 1]);
  });

  it('double les premiers jours quand chaque jour a déjà sa séance', () => {
    expect(revisionTargets(2, 3)).toEqual([2, 2, 1]);
    expect(revisionTargets(1, 3)).toEqual([1, 1, 1]);
  });

  it('donne toujours le nombre demandé, entre J-14 et J-1', () => {
    for (let left = 1; left <= 28; left++) {
      for (let count = 1; count <= 6; count++) {
        const days = revisionTargets(left, count);
        expect(days, `${left} jours, ${count} séances`).toHaveLength(count);
        expect(Math.min(...days)).toBe(1);
        expect(Math.max(...days)).toBeLessThanOrEqual(Math.min(left, 14));
        // Un jour ne sert deux fois que si tous les jours possibles sont pris.
        expect(new Set(days).size).toBe(Math.min(count, left, 14));
      }
    }
  });
});

describe('proposeRevision', () => {
  it('propose trois séances de 45 minutes à J-7, J-3 et J-1', () => {
    const exam = '2027-01-12';
    const p = proposeRevision({ examDate: exam, availability: availability(exam), now: NOW });
    expect(paris(p.sessions)).toEqual(['05 10:00-10:45', '09 10:00-10:45', '11 10:00-10:45']);
    expect(p).toMatchObject({ wanted: 3, alternative: null });
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 10, 14, 21, 28])(
    'à %i jours : jamais le jour du contrôle ni dans le passé',
    (left) => {
      const exam = addDays(TODAY, left);
      for (const count of [undefined, 1, 4, 6]) {
        const p = proposeRevision({
          examDate: exam,
          availability: availability(exam),
          now: NOW,
          count,
        });
        expect(p.sessions).toHaveLength(p.wanted);
        for (const s of p.sessions) {
          expect(Date.parse(s.start)).toBeGreaterThanOrEqual(NOW);
          expect(localDateStr(Date.parse(s.end), TZ) < exam).toBe(true);
        }
      }
    },
  );

  it('ne propose rien si le contrôle est aujourd’hui ou passé', () => {
    for (const examDate of [TODAY, '2027-01-02']) {
      const p = proposeRevision({ examDate, availability: availability(examDate), now: NOW });
      expect(p).toEqual({ sessions: [], wanted: 0, alternative: null });
    }
  });

  it('place la séance 30 minutes après le dernier cours, au quart d’heure', () => {
    const exam = '2027-01-05';
    const day: [string, string][] = [
      ['10:00', '11:00'],
      ['16:55', '19:00'],
    ];
    const p = proposeRevision({
      examDate: exam,
      availability: availability(exam, { [TODAY]: day }, [
        course(TODAY, '08:00', '10:00'),
        course(TODAY, '11:00', '16:55'),
      ]),
      now: NOW,
    });
    expect(paris(p.sessions)).toEqual(['04 17:30-18:15']);
  });

  it('réduit la pause, puis prend un creux dans la journée, si la fin de journée est trop courte', () => {
    const exam = '2027-01-05';
    const of = (days: [string, string][], end: string) =>
      paris(
        proposeRevision({
          examDate: exam,
          availability: availability(exam, { [TODAY]: days }, [course(TODAY, '08:00', end)]),
          now: NOW,
        }).sessions,
      );
    expect(of([['18:00', '19:00']], '18:00')).toEqual(['04 18:00-18:45']);
    expect(
      of(
        [
          ['10:00', '11:00'],
          ['18:30', '19:00'],
        ],
        '18:30',
      ),
    ).toEqual(['04 10:00-10:45']);
  });

  it('prend le jour libre le plus proche, d’abord plus tôt', () => {
    const exam = '2027-01-18'; // J-7 : 11, J-3 : 15, J-1 : 17.
    const p = proposeRevision({
      examDate: exam,
      availability: availability(exam, { '2027-01-15': [], '2027-01-17': [] }),
      now: NOW,
    });
    expect(offsets(exam, p.sessions)).toEqual([7, 4, 2]);
  });

  it('garde les jours visés libres : une séance déplacée ne prend pas la place d’une autre', () => {
    const exam = '2027-01-07'; // Trois jours : 4, 5 et 6.
    const p = proposeRevision({
      examDate: exam,
      availability: availability(exam, { '2027-01-05': [] }),
      now: NOW,
    });
    expect(offsets(exam, p.sessions)).toEqual([3, 3, 1]);
    expect(paris(p.sessions).slice(0, 2)).toEqual(['04 10:00-10:45', '04 11:00-11:45']);
  });

  it('sépare deux séances du même jour', () => {
    const exam = '2027-01-05';
    const p = proposeRevision({
      examDate: exam,
      availability: availability(exam, { [TODAY]: [['14:00', '16:15']] }),
      now: NOW,
      count: 3,
    });
    expect(paris(p.sessions)).toEqual(['04 14:00-14:45', '04 15:00-15:45']);
  });

  it('dit ce qui est possible quand la place manque', () => {
    const exam = '2027-01-07';
    const p = proposeRevision({
      examDate: exam,
      availability: availability(exam, {
        '2027-01-04': [['17:00', '17:45']],
        '2027-01-05': [['17:00', '17:30']],
        '2027-01-06': [['17:00', '18:00']],
      }),
      now: NOW,
    });
    expect(p.sessions).toHaveLength(2);
    expect(p).toMatchObject({ wanted: 3, alternative: { count: 3, minutes: 30 } });
  });

  it('propose la meilleure alternative même si tout ne tient pas', () => {
    const exam = '2027-01-06';
    const days = { '2027-01-04': [['17:00', '17:20']], '2027-01-05': [] } as Record<
      string,
      [string, string][]
    >;
    const p = proposeRevision({
      examDate: exam,
      availability: availability(exam, days),
      now: NOW,
    });
    expect(p).toEqual({ sessions: [], wanted: 2, alternative: { count: 1, minutes: 20 } });
  });

  it('aucun créneau : ni séance ni alternative', () => {
    const p = proposeRevision({
      examDate: '2027-01-12',
      availability: { timezone: TZ, slots: [], busy: [], coursesIssue: null, aiLinked: false },
      now: NOW,
    });
    expect(p).toEqual({ sessions: [], wanted: 3, alternative: null });
  });

  it('garde les heures locales au changement d’heure', () => {
    // Passage à l'heure d'été dans la nuit du 27 au 28 mars 2027.
    const now = Date.parse('2027-03-22T07:00:00Z');
    const slots = [];
    for (let d = '2027-03-22'; d < '2027-03-30'; d = addDays(d, 1))
      slots.push(range(d, '08:00', '19:00'));
    const p = proposeRevision({
      examDate: '2027-03-30',
      availability: { timezone: TZ, slots, busy: [], coursesIssue: null, aiLinked: false },
      now,
    });
    expect(paris(p.sessions)).toEqual(['23 10:00-10:45', '27 10:00-10:45', '29 10:00-10:45']);
    expect(p.sessions.map((s) => s.start.slice(11, 16))).toEqual(['09:00', '09:00', '08:00']);
  });
});

describe('proposeRevision avec des séances gardées', () => {
  const kept = [range('2027-01-05', '17:30', '18:15')];

  it('complète le plan sans toucher aux séances gardées', () => {
    const { sessions, wanted } = proposeRevision({
      examDate: '2027-01-11',
      availability: availability('2027-01-11'),
      now: NOW,
      kept,
    });
    expect(wanted).toBe(3);
    expect(paris(sessions)).toEqual(['08 10:00-10:45', '10 10:00-10:45']);
  });

  it('ne remet pas une séance le jour d’une séance gardée tant qu’un autre jour est libre', () => {
    const { sessions } = proposeRevision({
      examDate: '2027-01-07',
      availability: availability('2027-01-07'),
      now: NOW,
      count: 3,
      kept: [range('2027-01-06', '10:00', '10:45')],
    });
    expect(offsets('2027-01-07', sessions)).toEqual([3, 2]);
  });

  it('n’ajoute rien quand les séances gardées suffisent, même déjà passées', () => {
    expect(
      proposeRevision({
        examDate: '2027-01-11',
        availability: availability('2027-01-11'),
        now: NOW,
        count: 1,
        kept: [range('2027-01-02', '10:00', '10:45')],
      }).sessions,
    ).toEqual([]);
  });
});

describe('revisionSessionProblem', () => {
  const check = (
    session: { start: string; end: string },
    busy: BusyTime[] = [],
    others: { start: string; end: string }[] = [],
  ) =>
    revisionSessionProblem(session, {
      examDate: '2027-01-12',
      timezone: TZ,
      busy,
      others,
      now: NOW,
    });

  it('accepte une heure libre, même hors des créneaux proposés', () => {
    expect(check(range('2027-01-05', '20:00', '20:45'))).toBeNull();
  });

  it('refuse le jour du contrôle, le passé et une séance après minuit', () => {
    expect(check(range('2027-01-12', '07:00', '07:45'))).toBe(
      'Choisissez un jour avant le contrôle.',
    );
    expect(check(range('2027-01-03', '10:00', '10:45'))).toBe('Cette heure est déjà passée.');
    expect(check({ start: iso('2027-01-05', '23:45'), end: iso('2027-01-06', '00:30') })).toBe(
      'La séance doit finir avant minuit.',
    );
    expect(check({ start: '', end: '' })).toBe('Choisissez un jour et une heure.');
  });

  it('refuse un cours, un événement ou une autre séance à la même heure', () => {
    const session = range('2027-01-05', '10:00', '10:45');
    expect(check(session, [course('2027-01-05', '10:30', '11:30')])).toBe(
      'Vous avez cours à cette heure : MATHS.',
    );
    const event: BusyTime = {
      ...range('2027-01-05', '09:00', '10:15'),
      kind: 'event',
      label: 'Dentiste',
    };
    expect(check(session, [event])).toBe('Déjà pris dans votre agenda : Dentiste.');
    expect(check(session, [], [range('2027-01-05', '10:30', '11:15')])).toBe(
      'Une autre séance du plan est à cette heure.',
    );
  });

  it('deux plages qui se touchent ne se chevauchent pas', () => {
    expect(
      check(range('2027-01-05', '10:00', '10:45'), [course('2027-01-05', '09:00', '10:00')]),
    ).toBeNull();
  });
});
