/** Cours recopiés dans Google Agenda : masqués dans l'Agenda, où le cours est déjà dessiné. Fonctions pures. */
import { zonedToUtcMs } from '@panel/shared';
import type { CalendarEvent } from '@panel/shared';

/** Cours tel que l'API le donne : « AAAA-MM-JJ HH:MM », à l'heure de l'établissement. */
export interface CourseHours {
  start_date?: unknown;
  end_date?: unknown;
  isAnnule?: unknown;
}

const COURSE_TIME = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/;

function courseMs(value: unknown, tz: string): number {
  const match = COURSE_TIME.exec(String(value ?? ''));
  return match ? zonedToUtcMs(match[1]!, match[2]!, tz) : NaN;
}

/**
 * Événements qui ont exactement les heures d'un cours. Une tâche planifiée par Panel n'est jamais un cours. Un cours
 * annulé libère son heure : seul l'événement reconnu comme ce cours (`cancelled`) est un doublon.
 */
export function courseDuplicates(
  events: CalendarEvent[],
  courses: CourseHours[],
  cancelled: CalendarEvent[],
  tz: string,
): Set<string> {
  const hours = new Set(
    courses
      .filter((c) => !c.isAnnule)
      .map((c) => `${courseMs(c.start_date, tz)}-${courseMs(c.end_date, tz)}`),
  );
  return new Set(
    events
      .filter(
        (e) =>
          !e.allDay &&
          !e.taskId &&
          (hours.has(`${Date.parse(e.start)}-${Date.parse(e.end)}`) ||
            cancelled.some((c) => c.id === e.id)),
      )
      .map((e) => e.id),
  );
}
