import { z } from 'zod';

/** Notifications push (Web Push) : types d'alerte, activables séparément pour tout le compte. */
export const PUSH_KINDS = ['grades', 'homework', 'mails', 'reminder'] as const;
export type PushKind = (typeof PUSH_KINDS)[number];
export type PushSettings = Record<PushKind, boolean>;

/** Heure locale à partir de laquelle part le rappel du soir (contrôles, devoirs et tâches du lendemain). */
export const PUSH_REMINDER_HOUR = 18;

export const pushSettingsSchema = z
  .object({
    grades: z.boolean(),
    homework: z.boolean(),
    mails: z.boolean(),
    reminder: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Aucune modification' });
export type PushSettingsInput = z.infer<typeof pushSettingsSchema>;

/**
 * Services push des navigateurs. L'adresse vient du navigateur et le serveur y envoie des requêtes : toute autre
 * destination est refusée.
 */
const PUSH_HOSTS =
  /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com|([a-z0-9-]+\.)*push\.apple\.com)$/;

export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.port === '' &&
      url.username === '' &&
      url.password === '' &&
      PUSH_HOSTS.test(url.hostname)
    );
  } catch {
    return false;
  }
}

/** Abonnement d'un navigateur (`PushSubscription.toJSON()`) : clés en base64url. */
export const pushSubscriptionSchema = z.object({
  endpoint: z.string().max(2000).refine(isPushEndpoint, 'Service de notifications inconnu'),
  keys: z.object({
    /** Point P-256 non compressé (65 octets). */
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/, 'Clé invalide'),
    /** Secret d'authentification (16 octets). */
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/, 'Clé invalide'),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

/** Abonnement de l'application Android : identifiant d'installation Firebase, et clés comme celles d'un navigateur. */
export const fcmSubscriptionSchema = z.object({
  fid: z.string().regex(/^[A-Za-z0-9_-]{10,200}$/, 'Identifiant invalide'),
  keys: pushSubscriptionSchema.shape.keys,
});
export type FcmSubscriptionInput = z.infer<typeof fcmSubscriptionSchema>;

/** Abonnement de l'application iOS : adresse de l'appareil chez Apple, et clés comme celles d'un navigateur. */
export const apnsSubscriptionSchema = z.object({
  deviceToken: z.string().regex(/^[0-9a-f]{64,400}$/, 'Identifiant invalide'),
  /** Construction d'essai : Apple la sert par d'autres serveurs. */
  sandbox: z.boolean().optional(),
  keys: pushSubscriptionSchema.shape.keys,
});
export type ApnsSubscriptionInput = z.infer<typeof apnsSubscriptionSchema>;

export interface PushStatus {
  /** Clé publique VAPID, à passer à `pushManager.subscribe`. */
  publicKey: string;
  settings: PushSettings;
  /** L'instance peut envoyer des notifications à l'application Android. */
  fcm: boolean;
  /** L'instance peut envoyer des notifications à l'application iOS. */
  apns: boolean;
}

/** Contenu d'une notification, chiffré de bout en bout jusqu'au service worker. */
export interface PushMessage {
  title: string;
  body: string;
  /** Page à ouvrir, relative à l'origine. */
  url: string;
  /** Une notification remplace la précédente de même `tag`. */
  tag?: string;
}
