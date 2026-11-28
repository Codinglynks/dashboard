import { z } from 'zod';

export const edLoginSchema = z.object({
  identifiant: z.string().trim().min(1).max(128),
  password: z.string().min(1).max(256),
});

export const edMfaSchema = z.object({
  challengeId: z.string().min(10).max(200),
  /** Index de la proposition choisie dans le QCM. */
  choice: z.number().int().min(0).max(20),
  /** Le mot de passe est redemandé (jamais stocké côté serveur, même temporairement). */
  password: z.string().min(1).max(256),
});

export const edStudentSchema = z.object({ studentId: z.number().int().positive() });

export interface EdStudentInfo {
  id: number;
  name: string;
  className?: string;
}

export interface EdStatus {
  linked: boolean;
  displayName: string | null;
  students: EdStudentInfo[];
  selectedStudentId: number | null;
  /** Le jeton École Directe a expiré : il faut se reconnecter (mot de passe non stocké). */
  needsReauth: boolean;
  lastSyncAt: string | null;
  lastStatus: 'ok' | 'error' | null;
  lastError: string | null;
}

export interface EdGradeInfo {
  ref: string;
  subject: string;
  title: string | null;
  date: string | null;
  value: string | null;
  outOf: string | null;
  coef: string | null;
  classAvg: string | null;
}

/** Période demandée pour l'emploi du temps École Directe (dates locales AAAA-MM-JJ). */
export const edTimetableQuerySchema = z.object({
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/** Cours de l'emploi du temps École Directe, normalisé (horaires en ISO avec fuseau). */
export interface EdTimetableEvent {
  id: string;
  start: string;
  end: string;
  subject: string;
  room: string | null;
  teacher: string | null;
  cancelled: boolean;
  modified: boolean;
}

export interface EdTimetableResponse {
  events: EdTimetableEvent[];
}
