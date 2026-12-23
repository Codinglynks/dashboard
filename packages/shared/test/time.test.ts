import { describe, expect, it } from 'vitest';
import { mondayOf, zonedToUtcMs } from '../src/time';

const iso = (date: string, time: string, tz: string) =>
  new Date(zonedToUtcMs(date, time, tz)).toISOString();

describe('mondayOf', () => {
  it('rend le lundi de la semaine, dimanche compris', () => {
    expect(mondayOf('2027-01-04')).toBe('2027-01-04');
    expect(mondayOf('2027-01-10')).toBe('2027-01-04');
    expect(mondayOf('2027-01-01')).toBe('2026-12-28');
  });
});

describe('zonedToUtcMs', () => {
  it('ne mélange pas les fuseaux d’un appel à l’autre', () => {
    expect(iso('2027-01-04', '08:00', 'Europe/Paris')).toBe('2027-01-04T07:00:00.000Z');
    expect(iso('2027-01-04', '08:00', 'Indian/Reunion')).toBe('2027-01-04T04:00:00.000Z');
    expect(iso('2027-07-05', '08:00', 'Europe/Paris')).toBe('2027-07-05T06:00:00.000Z');
  });
});
