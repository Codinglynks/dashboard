/**
 * Utilitaires de fuseaux horaires basés sur Intl (aucune dépendance).
 * Toutes les dates stockées/échangées sont en ISO UTC ; les règles utilisateur (heures de
 * journée, pauses, jours exclus) sont exprimées dans le fuseau de l'utilisateur.
 */

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('fr-FR', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Un format par fuseau : en créer un à chaque conversion coûte six fois plus de calcul. */
const offsetFormats = new Map<string, Intl.DateTimeFormat>();

function offsetFormat(tz: string): Intl.DateTimeFormat {
  let format = offsetFormats.get(tz);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    offsetFormats.set(tz, format);
  }
  return format;
}

/** Décalage (ms) du fuseau `tz` par rapport à UTC à l'instant `utcMs`. */
export function tzOffsetMs(utcMs: number, tz: string): number {
  const parts = offsetFormat(tz).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Convertit une date/heure « murale » dans `tz` (ex. 2025-03-10 08:00 Europe/Paris) en ms UTC. */
export function zonedToUtcMs(dateStr: string, timeStr: string, tz: string): number {
  const [y, mo, d] = dateStr.split('-').map(Number) as [number, number, number];
  const [h, mi] = timeStr.split(':').map(Number) as [number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi, 0);
  // Deux passes pour gérer correctement les changements d'heure.
  let ms = guess - tzOffsetMs(guess, tz);
  ms = guess - tzOffsetMs(ms, tz);
  return ms;
}

/** Date locale (YYYY-MM-DD) de l'instant `utcMs` dans `tz`. */
export function localDateStr(utcMs: number, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(utcMs));
  return parts; // en-CA => YYYY-MM-DD
}

/** Jour de la semaine (0 = dimanche) d'une date calendaire YYYY-MM-DD. */
export function weekdayOf(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** Lundi (YYYY-MM-DD) de la semaine contenant `dateStr`. */
export function mondayOf(dateStr: string): string {
  const wd = weekdayOf(dateStr); // 0 = dimanche
  return addDays(dateStr, wd === 0 ? -6 : 1 - wd);
}

/** Début (UTC ms) du jour local `dateStr` dans `tz`. */
export function startOfLocalDay(dateStr: string, tz: string): number {
  return zonedToUtcMs(dateStr, '00:00', tz);
}

export function minutesOfTime(t: string): number {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return h * 60 + m;
}
