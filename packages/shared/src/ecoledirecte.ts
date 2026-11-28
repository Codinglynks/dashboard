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
  /** `browser` : les appels École Directe partent du navigateur (extension anti-CORS). */
  mode: 'server' | 'browser' | null;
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

// --- Mode navigateur : les appels École Directe partent du navigateur de l'utilisateur ------------

const short = (n: number) => z.string().max(n);

export const edBrowserLinkSchema = z.object({
  account: z.object({
    id: z.number().int().positive(),
    accountType: short(4),
    displayName: short(80),
    students: z
      .array(
        z.object({
          id: z.number().int().positive(),
          name: short(80),
          className: short(40).optional(),
        }),
      )
      .max(12),
  }),
  /** Jeton « appareil de confiance » (évite le QCM à la prochaine connexion). */
  fa: z.object({ cn: short(400), cv: short(400) }).optional(),
});

export const edImportSchema = z.object({
  studentId: z.number().int().positive(),
  homework: z
    .array(
      z.object({
        id: short(64).min(1),
        subject: short(120),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        done: z.boolean(),
        content: short(1500),
      }),
    )
    .max(150),
  grades: z
    .array(
      z.object({
        id: short(64).min(1),
        subject: short(120),
        title: short(200),
        date: short(20),
        value: short(20),
        outOf: short(10),
        coef: short(10),
        classAverage: short(10),
      }),
    )
    .max(150),
});

export interface EdBrowserContext {
  linked: boolean;
  mode: 'server' | 'browser' | null;
  displayName: string | null;
  students: EdStudentInfo[];
  selectedStudentId: number | null;
  /** Rendu uniquement en mode navigateur, à l'utilisateur authentifié concerné. */
  fa: { cn: string; cv: string } | null;
}

/**
 * Connexion « de confiance navigateur » : le navigateur a authentifié l'utilisateur auprès d'École Directe
 * et annonce le compte obtenu. ⚠️ Le serveur ne peut pas le vérifier (voir README) : option à activer
 * explicitement (ED_TRUST_BROWSER_LOGIN).
 */
export const edBrowserLoginSchema = edBrowserLinkSchema;
