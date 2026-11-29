import { z } from 'zod';
import type { EdGradeInfo } from './ecoledirecte';
import type { MailSummary } from './gmail';

export const prioritySchema = z.enum(['low', 'normal', 'high', 'urgent']);
export type Priority = z.infer<typeof prioritySchema>;

export const taskStatusSchema = z.enum(['todo', 'in_progress', 'done']);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const taskSourceSchema = z.enum(['manual', 'ecoledirecte', 'gmail']);
export type TaskSource = z.infer<typeof taskSourceSchema>;

const isoDateTime = z.string().datetime({ offset: true });

export const taskInputSchema = z.object({
  title: z.string().trim().min(1, 'Titre requis').max(200),
  description: z.string().max(5000).nullable().optional(),
  estimatedMinutes: z.number().int().min(5).max(1440).nullable().optional(),
  priority: prioritySchema.default('normal'),
  dueAt: isoDateTime.nullable().optional(),
  status: taskStatusSchema.default('todo'),
});
export type TaskInput = z.infer<typeof taskInputSchema>;

export const taskPatchSchema = taskInputSchema.partial();
export type TaskPatch = z.infer<typeof taskPatchSchema>;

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
}

// --- Réglages de temps libre ------------------------------------------------------------------

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format HH:MM');

export const settingsSchema = z
  .object({
    timezone: z.string().min(1).max(64),
    dayStart: hhmm,
    dayEnd: hhmm,
    breaks: z.array(z.object({ start: hhmm, end: hhmm })).max(6),
    excludedDays: z.array(z.number().int().min(0).max(6)).max(7),
    minSlotMinutes: z.number().int().min(10).max(240),
  })
  .refine((s) => s.dayStart < s.dayEnd, { message: 'La fin de journée doit suivre le début' })
  .refine((s) => s.breaks.every((b) => b.start < b.end), {
    message: 'Chaque pause doit finir après son début',
  });
export type SettingsInput = z.infer<typeof settingsSchema>;

// --- Créneaux et planification ----------------------------------------------------------------

export interface Slot {
  start: string;
  end: string;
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
  freeSlots: Section<Slot[]>;
  tasks: Task[];
  homework: Task[];
  mails: Section<{ messages: MailSummary[]; unreadTotal: number | null }>;
  grades: EdGradeInfo[];
}

export interface WeekView {
  from: string;
  to: string;
  timezone: string;
  days: string[];
  events: Section<CalendarEvent[]>;
  freeSlots: Section<Slot[]>;
  scheduledTasks: Task[];
}
