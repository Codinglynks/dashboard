/**
 * Mises à jour de l'application Android. Le workflow `android.yml` dépose dans Workers KV un APK et un manifeste par canal,
 * servis en lecture seule par `/api/app/android/*`. L'application compare `versionCode`, commun aux deux canaux.
 */
import { z } from 'zod';

export const ANDROID_CHANNELS = ['release', 'nightly'] as const;
export type AndroidChannel = (typeof ANDROID_CHANNELS)[number];

/** Taille maximale d'une valeur dans Workers KV : l'application refuse aussi de télécharger davantage. */
export const ANDROID_APK_MAX_BYTES = 25 * 1024 * 1024;
export const ANDROID_NOTES_MAX = 4000;

export const androidManifestSchema = z.object({
  channel: z.enum(ANDROID_CHANNELS),
  /** 1.2.0 ou, pour une nightly, 1.2.0+<commit> (1.2.1-nightly.<commit> pour les toutes premières). */
  versionName: z.string().regex(/^\d+\.\d+\.\d+((\+|-nightly\.)[0-9a-f]{7,40})?$/),
  versionCode: z.number().int().min(1).max(2_100_000_000),
  /** Taille de l'APK, en octets. */
  size: z.number().int().min(1).max(ANDROID_APK_MAX_BYTES),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  notes: z.string().max(ANDROID_NOTES_MAX),
  publishedAt: z.iso.datetime(),
});
export type AndroidManifest = z.infer<typeof androidManifestSchema>;

/** Clés dans l'espace KV. */
export const androidManifestKey = (channel: AndroidChannel) => `${channel}.json`;
export const androidApkKey = (channel: AndroidChannel, versionCode: number) =>
  `${channel}/${versionCode}.apk`;
