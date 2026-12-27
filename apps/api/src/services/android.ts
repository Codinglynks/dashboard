import {
  androidManifestKey,
  androidManifestSchema,
  type AndroidChannel,
  type AndroidManifest,
} from '@panel/shared';
import type { Bindings } from '../env';
import { nowIso } from '../lib/http';

/** Dernière version publiée sur un canal ; null sans espace KV relié ou sans publication. */
export async function readAndroidManifest(
  env: Bindings,
  channel: AndroidChannel,
): Promise<AndroidManifest | null> {
  const manifest = await env.ANDROID_RELEASES?.get(androidManifestKey(channel), 'json');
  return manifest ? androidManifestSchema.parse(manifest) : null;
}

/** Version nécessaire de l'application Android ; null : toutes sont acceptées. */
export async function readAndroidMinimum(db: D1Database): Promise<string | null> {
  const row = await db
    .prepare("SELECT value FROM app_state WHERE key = 'android_minimum'")
    .first<{ value: string }>();
  return row?.value ?? null;
}

export async function writeAndroidMinimum(db: D1Database, version: string | null): Promise<void> {
  if (version === null) {
    await db.prepare("DELETE FROM app_state WHERE key = 'android_minimum'").run();
    return;
  }
  await db
    .prepare(
      `INSERT INTO app_state (key, value, updated_at) VALUES ('android_minimum', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(version, nowIso())
    .run();
}
