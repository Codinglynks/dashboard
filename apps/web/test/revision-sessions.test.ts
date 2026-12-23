import { describe, expect, it } from 'vitest';
import type { RevisionAvailability, Task } from '@panel/shared';
import { addDays, zonedToUtcMs } from '@panel/shared';
import {
  adapt,
  arrange,
  rowProblem,
  rowSlot,
  rowsOfPlan,
  type SessionRow,
} from '../src/panel/revision/sessions';

const TZ = 'Europe/Paris';
const EXAM = { date: '2027-01-12' };
const iso = (date: string, time: string) => new Date(zonedToUtcMs(date, time, TZ)).toISOString();
/** Lundi 4 janvier 2027, 7 h à Paris. */
const now = Date.parse(iso('2027-01-04', '07:00'));

/** Chaque jour libre de 8 h à 19 h, avec un cours de 8 h à 17 h le 11 janvier. */
const availability: RevisionAvailability = {
  timezone: TZ,
  coursesIssue: null,
  aiLinked: false,
  slots: Array.from({ length: 8 }, (_, i) => addDays('2027-01-04', i)).map((d) => ({
    start: iso(d, d === '2027-01-11' ? '17:00' : '08:00'),
    end: iso(d, '19:00'),
  })),
  busy: [
    {
      start: iso('2027-01-11', '08:00'),
      end: iso('2027-01-11', '17:00'),
      kind: 'course',
      label: 'MATHS',
    },
  ],
};

const task = (id: string, date: string, time: string, over: Partial<Task> = {}): Task => ({
  id,
  title: 'Réviser : MATHS',
  description: null,
  estimatedMinutes: 45,
  priority: 'normal',
  dueAt: iso(date, '23:59'),
  status: 'todo',
  source: 'manual',
  sourceRef: null,
  sourceUrl: null,
  scheduledStart: iso(date, time),
  scheduledEnd: new Date(Date.parse(iso(date, time)) + 45 * 60_000).toISOString(),
  calendarEventId: null,
  createdAt: iso('2027-01-04', '07:00'),
  updatedAt: iso('2027-01-04', '07:00'),
  completedAt: null,
  linkedRef: '1201:9107',
  linkedDate: EXAM.date,
  linkedSubject: 'MATHS',
  planId: 'plan',
  ...over,
});

const base = { exam: EXAM, availability, now };
const dates = (rows: SessionRow[]) => rows.map((r) => `${r.date} ${r.time} (${r.minutes})`);

describe('arrange', () => {
  it('propose J-7, J-3 et J-1', () => {
    const { rows, wanted, shortage } = arrange({ ...base, rows: [] });
    expect(dates(rows)).toEqual([
      '2027-01-05 10:00 (45)',
      '2027-01-09 10:00 (45)',
      '2027-01-11 17:30 (45)',
    ]);
    expect(wanted).toBe(3);
    expect(shortage).toBeNull();
  });

  it('garde les séances réglées à la main quand on en ajoute', () => {
    const { rows } = arrange({ ...base, rows: [] });
    const edited = rows.map((r, i) => (i === 1 ? { ...r, time: '14:30', kept: true } : r));
    const next = arrange({ ...base, rows: edited, count: 4, minutes: 30 });
    expect(next.rows).toHaveLength(4);
    expect(dates(next.rows)).toContain('2027-01-09 14:30 (30)');
    expect(next.rows.find((r) => r.time === '14:30')!.key).toBe(rows[1]!.key);
  });

  it('en retire en gardant les séances faites, puis les plus proches du contrôle', () => {
    const saved = rowsOfPlan(
      [
        task('c', '2027-01-11', '17:30'),
        task('a', '2027-01-03', '10:00', { status: 'done' }),
        task('b', '2027-01-09', '10:00'),
      ],
      TZ,
    );
    expect(saved.map((r) => r.key)).toEqual(['a', 'b', 'c']);
    const { rows } = arrange({ ...base, rows: saved, count: 2, minutes: 60 });
    expect(rows.map((r) => [r.key, r.minutes])).toEqual([
      ['a', 45],
      ['c', 60],
    ]);
  });

  it('garde les objectifs déjà proposés quand la durée ou le nombre change', () => {
    const { rows } = arrange({ ...base, rows: [] });
    expect(rows.map((r) => r.objective)).toEqual([null, null, null]);
    const proposed = rows.map((r, i) => ({ ...r, objective: `Objectif ${i + 1}`, kept: i === 1 }));
    const more = arrange({ ...base, rows: proposed, count: 4, minutes: 30 }).rows;
    expect(more.find((r) => r.key === rows[1]!.key)!.objective).toBe('Objectif 2');
    expect(more.map((r) => r.objective).filter(Boolean)).toHaveLength(3);
    const saved = rowsOfPlan([task('a', '2027-01-05', '10:00', { description: 'Fiche' })], TZ);
    expect(saved[0]!.objective).toBe('Fiche');
    const moved = adapt({ ...base, exam: { date: '2027-01-10' }, rows: saved });
    expect(moved.rows[0]).toMatchObject({ key: 'a', objective: 'Fiche' });
  });

  it('dit combien de séances tiennent et propose plus court', () => {
    const tight: RevisionAvailability = {
      ...availability,
      slots: [
        { start: iso('2027-01-05', '18:00'), end: iso('2027-01-05', '18:45') },
        { start: iso('2027-01-09', '18:00'), end: iso('2027-01-09', '18:30') },
      ],
    };
    expect(arrange({ ...base, availability: tight, rows: [], count: 2 })).toMatchObject({
      wanted: 2,
      shortage: { placed: 1, minutes: 45, alternative: { count: 2, minutes: 30 } },
    });
  });
});

describe('rowProblem', () => {
  const [saved] = rowsOfPlan([task('a', '2027-01-11', '10:00')], TZ);
  const check = (row: SessionRow, planDate?: string) =>
    rowProblem(row, { ...base, rows: [row], planDate });

  it('refuse une heure de cours, et demande le jour et l’heure', () => {
    const row = { ...saved!, task: undefined };
    expect(check(row)).toBe('Vous avez cours à cette heure : MATHS.');
    expect(check({ ...row, date: '' })).toBe('Choisissez un jour et une heure.');
    expect(rowSlot({ ...row, time: '' }, TZ)).toBeNull();
    expect(check({ ...row, date: '2027-01-12' })).toBe('Choisissez un jour avant le contrôle.');
    expect(check({ ...row, time: '17:30' })).toBeNull();
  });

  it('ne revérifie pas une séance laissée telle quelle, sauf si le contrôle a changé de jour', () => {
    expect(check(saved!, EXAM.date)).toBeNull();
    expect(check({ ...saved!, time: '10:15' }, EXAM.date)).toMatch(/^Vous avez cours/);
    expect(check(saved!, '2027-01-13')).toMatch(/^Vous avez cours/);
  });

  it('laisse une séance faite', () => {
    const [done] = rowsOfPlan([task('a', '2027-01-11', '10:00', { status: 'done' })], TZ);
    expect(check(done!)).toBeNull();
  });
});

describe('adapt', () => {
  const rows = rowsOfPlan(
    [
      task('a', '2027-01-04', '17:30', { status: 'done' }),
      task('b', '2027-01-08', '17:30'),
      task('c', '2027-01-11', '17:30'),
    ],
    TZ,
  );

  it('garde les séances faites et replace les autres sans les recréer', () => {
    const sooner = adapt({ ...base, exam: { date: '2027-01-08' }, rows });
    expect(sooner.rows.map((r) => r.task?.id)).toEqual(['a', 'b', 'c']);
    expect(dates(sooner.rows)[0]).toBe('2027-01-04 17:30 (45)');
    expect(sooner.rows.slice(1).every((r) => r.date < '2027-01-08')).toBe(true);
    expect(sooner.shortage).toBeNull();
  });

  it('dit quand la place manque avant la nouvelle date', () => {
    const { rows: left, shortage } = adapt({
      ...base,
      availability: { ...availability, slots: [] },
      exam: { date: '2027-01-06' },
      rows,
    });
    expect(left.map((r) => r.task?.id)).toEqual(['a']);
    expect(shortage).toMatchObject({ placed: 1 });
  });

  it('ne propose rien de plus quand tout est déjà fait', () => {
    const all = rowsOfPlan([task('a', '2027-01-04', '17:30', { status: 'done' })], TZ);
    expect(adapt({ ...base, rows: all }).rows).toEqual(all);
  });
});
