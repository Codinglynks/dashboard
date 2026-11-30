import { describe, expect, it } from 'vitest';
import { startBounds, startInSlot } from '../src/panel/tasks/plan-time';

const tz = 'Europe/Paris';
// 14:00–16:00 à Paris (hiver, UTC+1)
const slot = { start: '2030-01-08T13:00:00.000Z', end: '2030-01-08T15:00:00.000Z' };
const now = Date.parse('2030-01-08T08:00:00.000Z');

describe('heure de début précise', () => {
  it('donne les bornes du créneau', () => {
    expect(startBounds(slot, tz, 45, now)).toEqual({ min: '14:00', max: '15:15' });
  });
  it('accepte une heure dans le créneau', () => {
    expect(startInSlot(slot, tz, '14:30', 60, now)).toEqual({
      startMs: Date.parse('2030-01-08T13:30:00.000Z'),
    });
  });
  it('refuse une heure qui déborde', () => {
    expect(startInSlot(slot, tz, '15:30', 60, now)).toHaveProperty('error');
    expect(startInSlot(slot, tz, '13:00', 60, now)).toHaveProperty('error');
  });
});
