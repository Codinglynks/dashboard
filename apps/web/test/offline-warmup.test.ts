import { describe, expect, it } from 'vitest';
import { localIsoDate } from '../src/edp/data';
import {
  WARMUP_INTERVAL_MS,
  mondayOf,
  warmupCourseRanges,
  warmupDue,
  warmupHomeworkDays,
  warmupWeeks,
} from '../src/panel/offline/warmupPlan';

// Mardi 1er décembre 2026, en milieu de journée (heure locale).
const today = new Date(2026, 11, 1, 14, 30);

describe('préchargement hors ligne', () => {
  it('semaines : la précédente, la courante et les trois suivantes (lundis)', () => {
    expect(localIsoDate(mondayOf(today))).toBe('2026-11-30');
    expect(localIsoDate(mondayOf(new Date(2026, 11, 6)))).toBe('2026-11-30');
    expect(warmupWeeks(today).map(localIsoDate)).toEqual([
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
    ]);
  });

  it('emploi du temps : mêmes périodes que Timetable (semaine, ou deux semaines en vue trois jours)', () => {
    const ranges = warmupCourseRanges(today).map(
      ([s, e]) => `${localIsoDate(s)}/${localIsoDate(e)}`,
    );
    expect(ranges).toContain('2026-11-30/2026-12-06');
    expect(ranges).toContain('2026-11-30/2026-12-13');
    expect(ranges).toContain('2026-12-14/2026-12-27');
    // L'API refuse plus de 14 jours.
    for (const [s, e] of warmupCourseRanges(today)) {
      expect((e.getTime() - s.getTime()) / 86_400_000).toBeLessThan(14);
    }
  });

  it('cahier de textes : jours à venir puis semaine en cours, sans doublon', () => {
    const days = warmupHomeworkDays(today, ['2026-12-03', '2026-12-01', 'pas-une-date']);
    expect(days.slice(0, 2)).toEqual(['2026-12-01', '2026-12-03']);
    expect(days).toContain('2026-11-30');
    expect(days).toContain('2026-12-05');
    expect(new Set(days).size).toBe(days.length);
    expect(days).not.toContain('pas-une-date');
  });

  it('au plus une fois par demi-heure', () => {
    const now = Date.now();
    expect(warmupDue(null, now)).toBe(true);
    expect(warmupDue(now - 60_000, now)).toBe(false);
    expect(warmupDue(now - WARMUP_INTERVAL_MS, now)).toBe(true);
    expect(warmupDue(now + 60_000, now)).toBe(true);
  });
});
