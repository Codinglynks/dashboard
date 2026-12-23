import { fmtDateTime } from '../../format';

/** Créneaux calculés avec une copie de l'emploi du temps, faute d'avoir pu le relire. */
export function TimetableCopyNote({ date, tz }: { date: string | null | undefined; tz: string }) {
  if (!date) return null;
  return (
    <p className="panel-muted panel-timetable-note">
      L’emploi du temps n’a pas pu être actualisé : créneaux calculés avec celui du{' '}
      {fmtDateTime(date, tz)}.
    </p>
  );
}
