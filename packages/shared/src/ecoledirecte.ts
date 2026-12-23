import { z } from 'zod';

export const edLoginSchema = z.object({
  identifiant: z.string().trim().min(1).max(128),
  password: z.string().min(1).max(256),
  /** Rattachement : enregistrer le mot de passe (chiffré) pour se reconnecter sans le ressaisir. Opt-in. */
  rememberPassword: z.boolean().optional(),
});

/** Création de compte par invitation directement avec École Directe (sans identifiant Panel). */
export const edRegisterSchema = edLoginSchema.extend({
  token: z.string().min(10).max(200),
  acceptPrivacy: z.literal(true, {
    message: 'Vous devez accepter la politique de confidentialité',
  }),
});

export const edMfaSchema = z.object({
  challengeId: z.string().min(10).max(200),
  /** Index de la proposition choisie dans le QCM. */
  choice: z.number().int().min(0).max(20),
  /** Le mot de passe est redemandé : il n'est pas conservé pendant le QCM. */
  password: z.string().min(1).max(256),
  rememberPassword: z.boolean().optional(),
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
  /** Le jeton École Directe a expiré : il faut se reconnecter. */
  needsReauth: boolean;
  /** Mot de passe enregistré (opt-in) : le serveur se reconnecte seul quand le jeton expire. */
  passwordSaved: boolean;
  lastSyncAt: string | null;
  lastStatus: 'ok' | 'error' | null;
  lastError: string | null;
}

/** Compétence évaluée dans une évaluation : niveau de 1 (non atteint) à 4 (dépassé), `null` = non évaluée. */
export interface EdSkill {
  id: string;
  name: string;
  level: number | null;
}

export interface EdGradeInfo {
  ref: string;
  subject: string;
  title: string | null;
  date: string | null;
  /** Vide pour une évaluation de compétence, qui porte alors `skills`. */
  value: string | null;
  outOf: string | null;
  coef: string | null;
  classAvg: string | null;
  skills?: EdSkill[];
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

// --- Endpoints de données École Directe (frontend EDP) -------------------------------------------

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date AAAA-MM-JJ attendue');

/** Année scolaire « AAAA-AAAA » (vide = année en cours). */
export const edSchoolYearSchema = z
  .string()
  .regex(/^(\d{4}-\d{4})?$/, 'Année scolaire AAAA-AAAA attendue')
  .default('');

export const edDateParamSchema = isoDate;

/** Période de l'emploi du temps au format École Directe (14 jours au plus, contrôlé par la route). */
export const edCoursesQuerySchema = z.object({ start: isoDate, end: isoDate });

const edIds = z.array(z.number().int().positive()).max(100);

/** Devoirs cochés / décochés (identifiants `idDevoir`). */
export const edHomeworkDoneSchema = z
  .object({ done: edIds.default([]), notDone: edIds.default([]) })
  .refine((v) => v.done.length + v.notDone.length > 0, { message: 'Aucun devoir indiqué' });
export type EdHomeworkDoneInput = z.infer<typeof edHomeworkDoneSchema>;

export const edMessageFolderTypeSchema = z.enum(['received', 'sent', 'archived', 'draft']);
export type EdMessageFolderType = z.infer<typeof edMessageFolderTypeSchema>;

export const edMessagesQuerySchema = z.object({
  folder: edMessageFolderTypeSchema.default('received'),
  /** Identifiant du classeur (0 = boîte de réception). */
  classeur: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  year: edSchoolYearSchema,
});

export const edMessageQuerySchema = z.object({
  mode: z.enum(['destinataire', 'expediteur']).default('destinataire'),
  year: edSchoolYearSchema,
});

export const edMessageIdSchema = z.coerce.number().int().positive();

export const edMessageIdsSchema = z.object({ ids: edIds.min(1) });

export const edMessageMoveSchema = z.object({
  ids: edIds.min(1),
  folderId: z.number().int().positive(),
});

/** Destinataires possibles : enseignants (`P`) et personnels de l'établissement (`A`). */
export const edRecipientTypeSchema = z.enum(['P', 'A']);
export type EdRecipientType = z.infer<typeof edRecipientTypeSchema>;

export interface EdRecipient {
  type: EdRecipientType;
  id: number;
  name: string;
  /** Matière enseignée ou fonction, si École Directe l'indique. */
  detail: string | null;
}

/** Envoi d'un message. Tailles bornées : le relais (deploy/ed-proxy) refuse les corps de plus de 64 Ko. */
export const ED_MESSAGE_MAX_LENGTH = 10_000;
export const ED_MESSAGE_MAX_RECIPIENTS = 20;
export const edSendMessageSchema = z.object({
  recipients: z
    .array(z.object({ type: edRecipientTypeSchema, id: z.number().int().positive() }))
    .min(1)
    .max(ED_MESSAGE_MAX_RECIPIENTS),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(ED_MESSAGE_MAX_LENGTH),
});
export type EdSendMessageInput = z.infer<typeof edSendMessageSchema>;

export const edFolderSchema = z.object({ name: z.string().trim().min(1).max(60) });

export const edFolderIdSchema = z.coerce.number().int().positive();

export const edDocumentsQuerySchema = z.object({ year: edSchoolYearSchema });

/** Type de fichier École Directe (`leTypeDeFichier`), ex. FICHIER_CDT, NODEVOIR, PIECE_JOINTE. */
export const edFileTypeSchema = z.string().regex(/^[A-Z_]{2,40}$/, 'Type de fichier invalide');

/** Identifiant de fichier : numérique ou nom de fichier généré (lettres, chiffres, points, tirets). */
export const edFileIdSchema = z.string().regex(/^[A-Za-z0-9._-]{1,160}$/, 'Fichier invalide');

export const edFileQuerySchema = z.object({
  idDevoir: z.coerce.number().int().positive().optional(),
  /** Nom proposé au téléchargement (affichage seulement, nettoyé côté serveur). */
  name: z.string().max(200).optional(),
});
