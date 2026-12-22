import { z } from 'zod';

/**
 * Annonces diffusées par un admin à tous les utilisateurs. Trois niveaux, du moins au plus important :
 * l'ordre de ce tableau est l'ordre inverse d'affichage (les annonces « urgent » passent en premier).
 */
export const ANNOUNCEMENT_LEVELS = ['info', 'important', 'urgent'] as const;
export const announcementLevelSchema = z.enum(ANNOUNCEMENT_LEVELS);
export type AnnouncementLevel = z.infer<typeof announcementLevelSchema>;

export const ANNOUNCEMENT_TITLE_MAX = 120;
export const ANNOUNCEMENT_MESSAGE_MAX = 2000;

/** Rang d'affichage : 0 pour « urgent », puis « important », puis « info ». */
export function announcementRank(level: AnnouncementLevel): number {
  return ANNOUNCEMENT_LEVELS.length - 1 - ANNOUNCEMENT_LEVELS.indexOf(level);
}

const title = z.string().trim().min(1).max(ANNOUNCEMENT_TITLE_MAX);
// Texte brut : les retours à la ligne sont conservés, aucun HTML n'est interprété à l'affichage.
const message = z.string().trim().min(1).max(ANNOUNCEMENT_MESSAGE_MAX);
const expiresAt = z.string().datetime({ offset: true }).nullable();

// Sans valeurs par défaut : zod les appliquerait aussi aux champs absents d'une modification.
const announcementFields = z.object({
  title,
  message,
  level: announcementLevelSchema,
  expiresAt,
  active: z.boolean(),
});

export const announcementCreateSchema = announcementFields.extend({
  level: announcementLevelSchema.default('info'),
  expiresAt: expiresAt.default(null),
  active: z.boolean().default(true),
});
export type AnnouncementCreateInput = z.input<typeof announcementCreateSchema>;

export const announcementUpdateSchema = announcementFields
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Aucune modification' });
export type AnnouncementUpdateInput = z.input<typeof announcementUpdateSchema>;

export const ANNOUNCEMENT_STATUSES = ['active', 'expired', 'inactive'] as const;
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];

export const announcementQuerySchema = z.object({
  level: announcementLevelSchema.optional(),
  status: z.enum(ANNOUNCEMENT_STATUSES).optional(),
});

/** Annonce telle que la voit un utilisateur. */
export interface AnnouncementDto {
  id: string;
  title: string;
  message: string;
  level: AnnouncementLevel;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

/** Annonce vue depuis l'administration : état et nombre de lectures en plus. */
export interface AdminAnnouncementDto extends AnnouncementDto {
  active: boolean;
  status: AnnouncementStatus;
  createdByName: string | null;
  readCount: number;
}

export interface AdminAnnouncementsResponse {
  announcements: AdminAnnouncementDto[];
  /** Comptes actifs, pour afficher « lue par n sur m ». */
  userCount: number;
}

export interface AnnouncementsResponse {
  /** Annonces actives non lues, triées par niveau (urgent d'abord) puis de la plus récente à la plus ancienne. */
  unread: AnnouncementDto[];
  /** Annonces « urgent » actives, lues ou non (bandeau en haut de l'application). */
  urgent: AnnouncementDto[];
}
