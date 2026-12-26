/** Chiffres du résumé de l'année (page Compte), lus dans les devoirs du Cahier de textes. */
import { addDays } from '@panel/shared';
import { isPanelItem } from '../../edp/tasks-adapter';
import type { EdpHomeworks } from '../../edp/tasks-adapter';

/** Jours comptés pour les devoirs, aujourd'hui compris. */
const HOMEWORK_DAYS = 7;

/** Devoirs de l'école (sans les tâches du panel) à rendre dans les 7 prochains jours. */
export function homeworkProgress(homeworks: EdpHomeworks, today: string) {
  const end = addDays(today, HOMEWORK_DAYS);
  const items = Object.entries(homeworks)
    .filter(([date]) => date >= today && date < end)
    .flatMap(([, day]) => day)
    .filter((item) => item?.type === 'task' && !isPanelItem(item));
  return { done: items.filter((item) => item.isDone).length, total: items.length };
}

/** Premier contrôle à partir d'aujourd'hui. */
export function nextExam(homeworks: EdpHomeworks, today: string) {
  for (const date of Object.keys(homeworks).sort()) {
    if (date < today) continue;
    const exam = homeworks[date]?.find((item) => item?.isInterrogation);
    if (exam) {
      const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
      return { id: exam.id, date, subject: exam.subject, days };
    }
  }
  return null;
}
