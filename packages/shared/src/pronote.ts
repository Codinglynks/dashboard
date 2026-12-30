import { z } from 'zod';
import type { EdStatus } from './ecoledirecte';

/**
 * Pronote, intégration facultative : mêmes données que l'intégration École Directe (cahier de textes,
 * notes, emploi du temps, vie scolaire, messagerie), rendues au format École Directe pour l'interface
 * d'Ecole Directe Plus. École Directe reste la source par défaut quand les deux sont rattachés.
 */

/** Devoirs à venir demandés à Pronote : aujourd'hui et quatre semaines. */
export const PRONOTE_HOMEWORK_DAYS = 28;

export const pronoteAccountKindSchema = z.enum(['student', 'parent']);
export type PronoteAccountKind = z.infer<typeof pronoteAccountKindSchema>;

/** Adresse de l'espace Pronote (celle de la page de connexion, ex. https://0000000a.index-education.net/pronote/). */
export const pronoteUrlSchema = z
  .string()
  .trim()
  .min(1, 'Adresse Pronote requise')
  .max(300)
  .transform((value, ctx) => {
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Adresse Pronote invalide' });
      return z.NEVER;
    }
    if (url.protocol !== 'https:' || url.username || url.password || url.port) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'L’adresse Pronote doit commencer par https://',
      });
      return z.NEVER;
    }
    // Racine de l'espace : on retire la page (eleve.html, parent.html…) et les paramètres.
    const path = url.pathname.replace(/\/[^/]*\.html$/i, '').replace(/\/+$/, '');
    // Domaine seul : les espaces hébergés par Index Éducation sont tous sous /pronote.
    if (!path && url.hostname.endsWith('.index-education.net')) return `${url.origin}/pronote`;
    return `${url.origin}${path}`;
  });

export const pronoteLinkSchema = z.object({
  url: pronoteUrlSchema,
  kind: pronoteAccountKindSchema.default('student'),
  identifiant: z.string().trim().min(1).max(128),
  password: z.string().min(1).max(256),
});
export type PronoteLinkInput = z.input<typeof pronoteLinkSchema>;

/** Statut Pronote : même forme que celui d'École Directe, plus l'adresse de l'espace. */
export interface PronoteStatus extends EdStatus {
  url: string | null;
  /** Type de compte et identifiant rattachés : la reconnexion les reprend (seul le mot de passe est redemandé). */
  kind: PronoteAccountKind | null;
  username: string | null;
}
