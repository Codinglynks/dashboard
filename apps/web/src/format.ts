import { addDays, localDateStr, zonedToUtcMs } from '@panel/shared';
import type { IdentityInfo, MailReply } from '@panel/shared';

export const DEFAULT_TZ = 'Europe/Paris';

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${tz}|${JSON.stringify(opts)}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('fr-FR', { timeZone: tz, ...opts });
    cache.set(key, f);
  }
  return f;
}

export function fmtTime(iso: string, tz = DEFAULT_TZ): string {
  return fmt(tz, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

export function fmtDayShort(dateOrIso: string, tz = DEFAULT_TZ): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(dateOrIso)
    ? new Date(`${dateOrIso}T12:00:00Z`)
    : new Date(dateOrIso);
  const zone = /^\d{4}-\d{2}-\d{2}$/.test(dateOrIso) ? 'UTC' : tz;
  return fmt(zone, { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

export function fmtDayLong(dateStr: string): string {
  return fmt('UTC', { weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(`${dateStr}T12:00:00Z`),
  );
}

export function fmtDateTime(iso: string, tz = DEFAULT_TZ): string {
  return fmt(tz, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** « 27 décembre 2026 » */
export function fmtDate(iso: string, tz = DEFAULT_TZ): string {
  return fmt(tz, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
}

export function fmtDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

export function durationMinutes(startIso: string, endIso: string): number {
  return Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60000);
}

/** Minutes écoulées depuis minuit (heure locale du fuseau `tz`). */
export function minutesInDay(iso: string, tz = DEFAULT_TZ): number {
  const parts = fmt(tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(
    new Date(iso),
  );
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

export function dayOf(iso: string, tz = DEFAULT_TZ): string {
  return localDateStr(Date.parse(iso), tz);
}

export function todayStr(tz = DEFAULT_TZ): string {
  return localDateStr(Date.now(), tz);
}

/** Échéance « fin de journée » d'une date choisie dans un `<input type="date">`. */
export function dueFromDateInput(dateStr: string, tz = DEFAULT_TZ): string | null {
  if (!dateStr) return null;
  return new Date(zonedToUtcMs(dateStr, '23:59', tz)).toISOString();
}

export function dateInputFromDue(iso: string | null, tz = DEFAULT_TZ): string {
  return iso ? localDateStr(Date.parse(iso), tz) : '';
}

export function relativeDue(
  iso: string | null,
  tz = DEFAULT_TZ,
): { label: string; overdue: boolean } | null {
  if (!iso) return null;
  const today = todayStr(tz);
  const due = dayOf(iso, tz);
  if (due < today) return { label: `En retard (${fmtDayShort(due)})`, overdue: true };
  if (due === today) return { label: "Aujourd'hui", overdue: false };
  if (due === addDays(today, 1)) return { label: 'Demain', overdue: false };
  return { label: fmtDayShort(due), overdue: false };
}

/** Date limite et temps de rédaction d'un mail à répondre : « Demain • 5 min ». */
export function replyDetails(reply: MailReply, tz = DEFAULT_TZ): { label: string; soon: boolean } {
  const due = relativeDue(reply.dueDate && `${reply.dueDate}T12:00:00Z`, tz);
  return {
    label: [due?.label, reply.minutes && fmtDuration(reply.minutes)].filter(Boolean).join(' • '),
    soon: Boolean(reply.dueDate && reply.dueDate <= todayStr(tz)),
  };
}

/** Méthodes de connexion d'un compte. */
export const PROVIDER_LABEL: Record<IdentityInfo['provider'], string> = {
  password: 'Identifiant et mot de passe',
  google: 'Google',
  ecoledirecte: 'École Directe',
};

export const PRIORITY_LABEL = {
  urgent: 'Urgente',
  high: 'Haute',
  normal: 'Normale',
  low: 'Basse',
} as const;

export const WEEKDAYS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];

export const ERROR_LABELS: Record<string, string> = {
  google_not_connected: "Cette fonctionnalité Google n'est pas connectée.",
  google_reauth_required: 'La connexion Google a expiré : reconnectez-la.',
  google_error: 'Google est momentanément indisponible.',
  unavailable: 'Indisponible pour le moment.',
};
