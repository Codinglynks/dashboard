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

/** Rattachement par le QR code de l'application mobile Pronote, seul moyen pour un compte d'ENT. */
export const pronoteQrLinkSchema = z.object({
  /** Texte du QR code, tel que lu (`parsePronoteQr`). */
  qr: z.string().min(1).max(4000),
  /** Code à 4 chiffres choisi dans Pronote : il déchiffre le QR code. */
  pin: z.string().regex(/^\d{4}$/, 'Le code de vérification a 4 chiffres'),
});
export type PronoteQrLinkInput = z.input<typeof pronoteQrLinkSchema>;

export interface PronoteQr {
  /** Racine de l'espace. */
  url: string;
  kind: PronoteAccountKind;
  /** Identifiant et jeton, chiffrés par le code de vérification. */
  login: string;
  jeton: string;
}

const qrContentSchema = z.object({
  url: z.string().max(300),
  login: z.string().regex(/^([0-9a-f]{32})+$/i),
  jeton: z.string().regex(/^([0-9a-f]{32})+$/i),
});

/** Contenu d'un QR code de Pronote ; `null` pour tout autre QR code, ou un espace ni élève ni parent. */
export function parsePronoteQr(text: string): PronoteQr | null {
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch {
    return null;
  }
  const qr = qrContentSchema.safeParse(content);
  if (!qr.success) return null;
  const url = pronoteUrlSchema.safeParse(qr.data.url);
  const page = /\/(?:mobile\.)?(eleve|parent)\.html(?:[?#]|$)/i.exec(qr.data.url)?.[1];
  if (!url.success || !page) return null;
  return {
    url: url.data,
    kind: page.toLowerCase() === 'parent' ? 'parent' : 'student',
    login: qr.data.login,
    jeton: qr.data.jeton,
  };
}

/** Statut Pronote : même forme que celui d'École Directe, plus l'adresse de l'espace. */
export interface PronoteStatus extends EdStatus {
  url: string | null;
  /** Type de compte et identifiant rattachés : la reconnexion les reprend (seul le mot de passe est redemandé). */
  kind: PronoteAccountKind | null;
  username: string | null;
  /** Rattaché par QR code : la reconnexion en demande un nouveau. */
  qr: boolean;
}
