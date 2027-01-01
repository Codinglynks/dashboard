import { describe, expect, it } from 'vitest';
import type { CalendarEvent } from '@panel/shared';
import { courseDuplicates } from '../src/panel/tasks/course-duplicates';

const tz = 'Europe/Paris';
const course = (start: string, end: string, isAnnule = false) => ({
  start_date: `2030-01-08 ${start}`,
  end_date: `2030-01-08 ${end}`,
  isAnnule,
});
// Hiver : 08:00 à Paris = 07:00 UTC.
const event = (id: string, start: string, end: string, more: Partial<CalendarEvent> = {}) => ({
  id,
  title: id,
  start: `2030-01-08T${start}:00.000Z`,
  end: `2030-01-08T${end}:00.000Z`,
  allDay: false,
  ...more,
});
const hidden = (
  events: CalendarEvent[],
  courses: Parameters<typeof courseDuplicates>[1],
  cancelled: CalendarEvent[] = [],
) => [...courseDuplicates(events, courses, cancelled, tz)];

describe('cours recopiés dans Google Agenda', () => {
  it('masque un événement aux heures exactes d’un cours, quel que soit son fuseau', () => {
    const offset = { start: '2030-01-08T08:00:00+01:00', end: '2030-01-08T09:00:00+01:00' };
    expect(
      hidden(
        [event('utc', '07:00', '08:00'), event('paris', '', '', offset)],
        [course('08:00', '09:00')],
      ),
    ).toEqual(['utc', 'paris']);
  });

  it('garde un événement qui commence ou finit à une autre heure, ou un autre jour', () => {
    const tomorrow = { start: '2030-01-09T07:00:00Z', end: '2030-01-09T08:00:00Z' };
    expect(
      hidden(
        [
          event('court', '07:00', '07:55'),
          event('long', '07:00', '09:00'),
          event('demain', '', '', tomorrow),
        ],
        [course('08:00', '09:00'), course('09:00', '10:00')],
      ),
    ).toEqual([]);
  });

  it('garde une tâche planifiée et un événement sur la journée', () => {
    expect(
      hidden(
        [
          event('tâche', '07:00', '08:00', { taskId: 't1' }),
          event('journée', '', '', { start: '2030-01-08', end: '2030-01-09', allDay: true }),
        ],
        [course('08:00', '09:00')],
      ),
    ).toEqual([]);
  });

  it('ne masque à l’heure d’un cours annulé que l’événement reconnu comme ce cours', () => {
    const copy = event('copie', '07:00', '08:00');
    expect(
      hidden([copy, event('dentiste', '07:00', '08:00')], [course('08:00', '09:00', true)], [copy]),
    ).toEqual(['copie']);
  });

  it('ignore un cours sans heure lisible', () => {
    expect(hidden([event('a', '07:00', '08:00')], [{}])).toEqual([]);
  });
});
