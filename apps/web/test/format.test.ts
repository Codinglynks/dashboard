import { describe, expect, it } from 'vitest';
import {
  dateInputFromDue,
  dueFromDateInput,
  durationMinutes,
  fmtDuration,
  fmtTime,
  minutesInDay,
} from '../src/format';

describe('formats', () => {
  it("affiche l'heure dans le fuseau demandé", () => {
    expect(fmtTime('2026-03-02T07:00:00Z', 'Europe/Paris')).toBe('08:00');
    expect(fmtTime('2026-07-01T07:00:00Z', 'Europe/Paris')).toBe('09:00');
    expect(fmtTime('2026-03-02T07:00:00Z', 'America/New_York')).toBe('02:00');
    expect(minutesInDay('2026-03-02T07:30:00Z', 'Europe/Paris')).toBe(8 * 60 + 30);
  });
  it("convertit la date d'échéance saisie en fin de journée locale (et inversement)", () => {
    const iso = dueFromDateInput('2026-03-02', 'Europe/Paris');
    expect(iso).toBe('2026-03-02T22:59:00.000Z');
    expect(dateInputFromDue(iso, 'Europe/Paris')).toBe('2026-03-02');
    expect(dueFromDateInput('')).toBeNull();
  });
  it('formate les durées', () => {
    expect(fmtDuration(45)).toBe('45 min');
    expect(fmtDuration(60)).toBe('1 h');
    expect(fmtDuration(90)).toBe('1 h 30');
    expect(durationMinutes('2026-03-02T08:00:00Z', '2026-03-02T09:15:00Z')).toBe(75);
  });
});
