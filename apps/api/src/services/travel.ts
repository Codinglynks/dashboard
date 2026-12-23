/** Temps de trajet autour des événements de Google Agenda qui ont un lieu. Fonctions pures. */
import type { CalendarEvent } from '@panel/shared';
import { localDateStr } from '../lib/time';
import { mergeIntervals, type Interval } from './slots';

export interface Trip extends Interval {
  /** `null` : domicile ou établissement scolaire. */
  from: string | null;
  to: string | null;
}

interface Stay extends Interval {
  /** `null` : en cours, à l'établissement. */
  place: string | null;
}

/** Lien de visioconférence ou simple salle de classe : aucun déplacement. */
const NOT_A_PLACE =
  /^(https?:\/\/|(en ligne|en visio|visio|à distance|zoom|google meet|microsoft teams)\b|salle\s+\S*\d\S*$)/i;

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Même lieu, aussi quand un seul des deux porte l'adresse : « Gymnase » et « Gymnase, 3 rue des Lilas ». */
export function samePlace(a: string, b: string): boolean {
  if (normalize(a) === normalize(b)) return true;
  const short = [a, b].find((p) => !p.includes(','));
  const long = [a, b].find((p) => p.includes(','));
  return Boolean(short && long && normalize(long.split(',')[0]!) === normalize(short));
}

/**
 * Trajets de la période : avant un événement qui n'a pas lieu au même endroit que le précédent (ou que le cours
 * précédent), avant un cours qui suit un tel événement, et après le dernier événement de la journée. Un trajet
 * est raccourci s'il n'y a pas assez de temps entre les deux.
 */
export function computeTravel(p: {
  events: Pick<CalendarEvent, 'start' | 'end' | 'allDay' | 'location'>[];
  courses: Interval[];
  minutes: number;
  timezone: string;
}): Trip[] {
  const travel = p.minutes * 60_000;
  const located: Stay[] = p.events.flatMap((e) => {
    const place = e.location?.trim();
    if (e.allDay || !place || NOT_A_PLACE.test(place)) return [];
    return { start: Date.parse(e.start), end: Date.parse(e.end), place };
  });
  if (travel <= 0 || located.length === 0) return [];

  // À horaires égaux, le cours passe d'abord : l'événement est ce cours, recopié dans Google Agenda.
  const all: Stay[] = [
    ...mergeIntervals(p.courses).map((c) => ({ ...c, place: null })),
    ...located,
  ].sort((a, b) => a.start - b.start || b.end - a.end);
  const stays: Stay[] = [];
  for (const stay of all) {
    // Pendant un autre événement ou un cours : on y est déjà.
    if (stay.end > (stays[stays.length - 1]?.end ?? -Infinity)) stays.push(stay);
  }

  const day = (ms: number) => localDateStr(ms, p.timezone);
  const trips: Trip[] = [];
  const add = (trip: Trip) => {
    if (trip.end > trip.start) trips.push(trip);
  };
  stays.forEach((stay, i) => {
    const prev = stays[i - 1];
    const next = stays[i + 1];
    const start = Math.max(stay.start - travel, prev?.end ?? -Infinity);
    if (prev && day(prev.end - 1) === day(stay.start)) {
      const same =
        prev.place === null || stay.place === null
          ? prev.place === stay.place
          : samePlace(prev.place, stay.place);
      if (!same) add({ start, end: stay.start, from: prev.place, to: stay.place });
    } else if (stay.place !== null) {
      add({ start, end: stay.start, from: null, to: stay.place });
    }
    if (stay.place !== null && (!next || day(stay.end - 1) !== day(next.start))) {
      const end = Math.min(stay.end + travel, next?.start ?? Infinity);
      add({ start: stay.end, end, from: stay.place, to: null });
    }
  });
  return trips;
}
