import { z } from 'zod';
import type { EdGradeInfo } from './ecoledirecte';
import type { MailSummary, MailToReply } from './gmail';

export const prioritySchema = z.enum(['low', 'normal', 'high', 'urgent']);
export type Priority = z.infer<typeof prioritySchema>;

export const taskStatusSchema = z.enum(['todo', 'in_progress', 'done']);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const taskSourceSchema = z.enum(['manual', 'ecoledirecte', 'gmail']);
export type TaskSource = z.infer<typeof taskSourceSchema>;

const isoDateTime = z.string().datetime({ offset: true });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format AAAA-MM-JJ');

// Sans valeurs par défaut : zod les appliquerait aussi aux champs absents d'une modification.
export const taskFields = z.object({
  title: z.string().trim().min(1, 'Titre requis').max(200),
  description: z.string().max(5000).nullable().optional(),
  estimatedMinutes: z.number().int().min(5).max(1440).nullable().optional(),
  priority: prioritySchema,
  dueAt: isoDateTime.nullable().optional(),
  status: taskStatusSchema,
  /** Devoir École Directe auquel la tâche est liée (« Réviser pour ce contrôle »), voir `homeworkRef`. */
  linkedRef: z
    .string()
    .regex(/^(pronote:)?\d+:\d+$/, 'Référence de devoir invalide')
    .nullable()
    .optional(),
  /** Jour du devoir lié (AAAA-MM-JJ) : la tâche s'affiche ce jour-là, juste après le devoir. */
  linkedDate: isoDate.nullable().optional(),
  linkedSubject: z.string().trim().max(120).nullable().optional(),
});
export const taskInputSchema = taskFields.extend({
  priority: taskFields.shape.priority.default('normal'),
  status: taskFields.shape.status.default('todo'),
});
export type TaskInput = z.infer<typeof taskInputSchema>;

export const taskPatchSchema = taskFields.partial();
export type TaskPatch = z.infer<typeof taskPatchSchema>;

/**
 * Tâche dérivée d'un devoir École Directe (créée à la demande, pour le planifier) : le devoir reste
 * la carte affichée dans le Cahier de textes, la tâche porte le créneau Google Calendar.
 */
export const derivedTaskSchema = z.object({
  date: isoDate,
  subject: z.string().trim().min(1).max(120),
});
export type DerivedTaskInput = z.infer<typeof derivedTaskSchema>;

/**
 * Référence d'un devoir (sourceRef des tâches dérivées, linkedRef) : `{élève}:{idDevoir}` pour École Directe,
 * `pronote:{élève}:{idDevoir}` pour Pronote, pour que les deux sources ne se confondent jamais.
 */
export function homeworkRef(
  studentId: number | string,
  homeworkId: number | string,
  school: 'ecoledirecte' | 'pronote' = 'ecoledirecte',
): string {
  return school === 'pronote' ? `pronote:${studentId}:${homeworkId}` : `${studentId}:${homeworkId}`;
}

export interface Task {
  id: string;
  title: string;
  description: string | null;
  estimatedMinutes: number | null;
  priority: Priority;
  dueAt: string | null;
  status: TaskStatus;
  source: TaskSource;
  /** Référence de la source (ex. `{élève}:{idDevoir}` pour un devoir École Directe, id du mail Gmail). */
  sourceRef: string | null;
  sourceUrl: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  calendarEventId: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  /** Devoir lié (`{élève}:{idDevoir}`), jour et matière de ce devoir. */
  linkedRef: string | null;
  linkedDate: string | null;
  linkedSubject: string | null;
  /** Plan de révision dont la tâche est une séance (absent d'une copie hors ligne antérieure aux plans). */
  planId?: string | null;
  /** Séance dans Google Agenda : à jour ou à envoyer. `null` : gardée dans Panel seulement. */
  calendarState?: 'pending' | 'synced' | null;
}

// --- Réglages de temps libre ------------------------------------------------------------------

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format HH:MM');

export const settingsSchema = z
  .object({
    timezone: z.string().min(1).max(64),
    dayStart: hhmm,
    dayEnd: hhmm,
    breaks: z.array(z.object({ start: hhmm, end: hhmm })).max(6),
    /** Pause déjeuner personnelle : retirée des créneaux libres quand elle est activée. */
    lunchEnabled: z.boolean().default(true),
    lunchStart: hhmm.default('12:00'),
    lunchEnd: hhmm.default('13:30'),
    excludedDays: z.array(z.number().int().min(0).max(6)).max(7),
    minSlotMinutes: z.number().int().min(10).max(240),
    /** Trajet prévu quand un événement de Google Agenda a lieu ailleurs ; 0 : aucun. */
    travelMinutes: z.number().int().min(0).max(240).default(30),
  })
  .refine((s) => s.dayStart < s.dayEnd, { message: 'La fin de journée doit suivre le début' })
  .refine((s) => !s.lunchEnabled || s.lunchStart < s.lunchEnd, {
    message: 'Le déjeuner doit finir après son début',
  })
  .refine((s) => s.breaks.every((b) => b.start < b.end), {
    message: 'Chaque pause doit finir après son début',
  });
export type SettingsInput = z.infer<typeof settingsSchema>;

// --- Créneaux et planification ----------------------------------------------------------------

export interface Slot {
  start: string;
  end: string;
}

/**
 * Pourquoi les cours manquent (ou datent) dans des créneaux libres :
 * - `reauth` : session École Directe ou Pronote expirée ; `student` : aucun élève choisi ;
 * - `unavailable` : emploi du temps injoignable, aucun cours retiré ;
 * - `partial` : injoignable, seuls les cours d'une partie de la période sont retirés ;
 * - `outdated` : injoignable, cours retirés d'après une copie ancienne (`fetchedAt`).
 */
export interface CoursesIssue {
  reason: 'reauth' | 'student' | 'unavailable' | 'partial' | 'outdated';
  school: 'ecoledirecte' | 'pronote';
  fetchedAt?: string;
}

export interface FreeSlots {
  slots: Slot[];
  /** `null` : cours pris en compte, ou aucun compte scolaire rattaché. */
  coursesIssue: CoursesIssue | null;
}

/** Trajet entre deux lieux ; `null` : domicile ou établissement scolaire. */
export interface Travel extends Slot {
  from: string | null;
  to: string | null;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string | null;
  htmlLink?: string | null;
  /** Créé par Panel pour une tâche. */
  taskId?: string | null;
  /** Plan de révision dont la tâche est une séance. */
  planId?: string | null;
}

export interface Suggestion {
  taskId: string;
  title: string;
  start: string;
  end: string;
}

export const scheduleSchema = z.object({
  taskId: z.string().min(1),
  start: isoDateTime,
  end: isoDateTime,
});

/** Déplacement d'un événement Google Agenda (nouvelle plage horaire). */
export const rescheduleSchema = z.object({
  start: isoDateTime,
  end: isoDateTime,
});

/** Cours annulés à supprimer de Google Agenda : `from` et `to` sont la plage où ils ont été trouvés. */
export const cancelledCoursesSchema = z.object({
  from: isoDateTime,
  to: isoDateTime,
  eventIds: z.array(z.string().min(1).max(1024)).min(1).max(20),
});

export const suggestQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(21).default(7),
});

// --- Tableau de bord --------------------------------------------------------------------------

/** Une section du tableau de bord peut échouer sans faire échouer les autres. */
export type Section<T> = { ok: true; data: T } | { ok: false; error: string };

export interface TodayView {
  date: string;
  timezone: string;
  integrations: {
    calendar: boolean;
    gmail: boolean;
    googleNeedsReauth: boolean;
    ecoledirecte: boolean;
    ecoledirecteNeedsReauth: boolean;
  };
  events: Section<CalendarEvent[]>;
  tasks: Task[];
  mails: Section<{
    messages: MailSummary[];
    unreadTotal: number | null;
    toReply: MailToReply[];
    toReplyTotal: number;
  }>;
  grades: EdGradeInfo[];
}

export interface WeekView {
  from: string;
  to: string;
  timezone: string;
  days: string[];
  events: Section<CalendarEvent[]>;
  scheduledTasks: Task[];
}
