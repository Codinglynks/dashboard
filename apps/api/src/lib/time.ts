/** Utilitaires de fuseaux horaires : implémentation partagée avec le frontend (@panel/shared). */
export {
  addDays,
  isValidTimeZone,
  localDateStr,
  minutesOfTime,
  mondayOf,
  startOfLocalDay,
  tzOffsetMs,
  weekdayOf,
  zonedToUtcMs,
} from '@panel/shared';

/** « mardi 1 décembre » */
export const longDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
