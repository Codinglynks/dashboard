/** Reconnaît, parmi les événements de Google Agenda, ceux qui sont des cours annulés. Fonctions pures. */
import type { Interval } from './slots';

export interface CancelledCourse extends Interval {
  subject: string;
}

/** Mots sans valeur pour reconnaître une matière. */
const IGNORED = new Set(['cours', 'les', 'des', 'aux', 'pour', 'avec', 'and', 'the']);
/** Mots absents d'un sigle : « Sciences de la vie et de la Terre » → SVT. */
const NOT_IN_INITIALS = new Set([...IGNORED, 'de', 'du', 'la', 'le', 'et', 'en', 'l', 'd', 'a']);

const words = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

const significant = (list: string[]) =>
  list
    .filter((w) => w.length >= 3 && !IGNORED.has(w))
    .map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));

/** « ED.PHYSIQUE & SPORT. » → « eps ». */
const initials = (list: string[]) => {
  const kept = list.filter((w) => !NOT_IN_INITIALS.has(w));
  return kept.length > 1 ? kept.map((w) => w[0]).join('') : '';
};

/** Le titre nomme-t-il cette matière ? « Maths » et « MATHEMATIQUES », « SVT » et « SCIENCES VIE & TERRE ». */
export function namesSubject(title: string, subject: string): boolean {
  const [t, s] = [words(title), words(subject)];
  const subjectWords = significant(s);
  if (significant(t).some((a) => subjectWords.some((b) => a.startsWith(b) || b.startsWith(a))))
    return true;
  const [ti, si] = [initials(t), initials(s)];
  return (si !== '' && (t.includes(si) || ti === si)) || (ti !== '' && s.includes(ti));
}

/** Cours annulé correspondant à l'événement : mêmes heures exactement, et matière dans le titre. */
export function cancelledCourseOf(
  event: { title: string; start: string; end: string; allDay: boolean; taskId?: string | null },
  cancelled: CancelledCourse[],
): CancelledCourse | undefined {
  // Une tâche planifiée par Panel n'est jamais un cours, même « Réviser les maths » à la même heure.
  if (event.allDay || event.taskId) return undefined;
  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  return cancelled.find(
    (c) => c.start === start && c.end === end && namesSubject(event.title, c.subject),
  );
}
