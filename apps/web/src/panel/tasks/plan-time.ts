/**
 * Heure de début précise dans un créneau libre (fenêtre « Planifier ») : fonctions pures.
 * Le créneau ne traverse jamais minuit (il est borné par la journée de travail), l'heure choisie se
 * ramène donc à un décalage en minutes depuis le début du créneau.
 */
import type { Slot } from '@panel/shared';
import { minutesInDay } from '../../format';

export const MIN_LEAD_MS = 5 * 60_000;

export const toHHMM = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export function parseHHMM(value: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Bornes (HH:MM) de l'heure de début possible : début du créneau (pas dans le passé) → fin − durée. */
export function startBounds(
  slot: Slot,
  tz: string,
  minutes: number,
  nowMs: number,
): { min: string; max: string } | null {
  const earliest = Math.max(Date.parse(slot.start), nowMs + MIN_LEAD_MS);
  const latest = Date.parse(slot.end) - minutes * 60_000;
  if (latest < earliest) return null;
  // Arrondi à la minute supérieure : le créneau ne démarre jamais dans le passé.
  const minMs = Math.ceil(earliest / 60_000) * 60_000;
  const base = minutesInDay(slot.start, tz);
  const startMs = Date.parse(slot.start);
  const at = (ms: number) => toHHMM(base + Math.round((ms - startMs) / 60_000));
  return { min: at(minMs), max: at(Math.floor(latest / 60_000) * 60_000) };
}

/** Début (ms) d'une heure `HH:MM` dans le créneau, ou le motif du refus. */
export function startInSlot(
  slot: Slot,
  tz: string,
  hhmm: string,
  minutes: number,
  nowMs: number,
): { startMs: number } | { error: string } {
  const wanted = parseHHMM(hhmm);
  if (wanted === null) return { error: 'Heure invalide.' };
  const bounds = startBounds(slot, tz, minutes, nowMs);
  if (!bounds) return { error: 'Ce créneau est trop court pour la durée choisie.' };
  const startMs = Date.parse(slot.start) + (wanted - minutesInDay(slot.start, tz)) * 60_000;
  if (startMs < Date.parse(slot.start) || startMs + minutes * 60_000 > Date.parse(slot.end))
    return { error: `Choisissez une heure de début entre ${bounds.min} et ${bounds.max}.` };
  if (startMs < nowMs + MIN_LEAD_MS) return { error: 'Cette heure est déjà passée.' };
  return { startMs };
}
