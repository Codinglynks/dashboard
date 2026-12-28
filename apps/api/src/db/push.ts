import {
  PUSH_KINDS,
  type PushKind,
  type PushSettings,
  type PushSettingsInput,
  type ApnsSubscriptionInput,
  type FcmSubscriptionInput,
  type PushSubscriptionInput,
} from '@panel/shared';
import type { Bindings } from '../env';
import { decryptJson, encryptJson, sha256Hex } from '../lib/crypto';
import { nowIso, nowSec } from '../lib/http';

/** Appareils par compte : au-delà, le plus ancien est oublié (un envoi = une sous-requête). */
const MAX_DEVICES = 5;

/** Navigateur (Web Push), application Android (Firebase) ou application iOS (Apple). */
type DeviceSubscription = PushSubscriptionInput | FcmSubscriptionInput | ApnsSubscriptionInput;

export type StoredSubscription = DeviceSubscription & {
  /** Origine de l'instance, donnée au service push comme contact. */
  origin: string;
};

export const pushContext = (userId: string) => `push:${userId}`;

export async function getPushSettings(db: D1Database, userId: string): Promise<PushSettings> {
  const row = await db
    .prepare('SELECT grades, homework, mails, reminder FROM push_settings WHERE user_id = ?')
    .bind(userId)
    .first<Record<PushKind, number>>();
  return {
    grades: row?.grades !== 0,
    homework: row?.homework !== 0,
    mails: row?.mails !== 0,
    reminder: row?.reminder !== 0,
  };
}

/** Réactiver les mails repart de maintenant : ceux reçus entre-temps ne sont pas annoncés. */
export async function savePushSettings(
  db: D1Database,
  userId: string,
  patch: PushSettingsInput,
): Promise<void> {
  const statements = [ensureSettings(db, userId)];
  for (const kind of PUSH_KINDS) {
    const value = patch[kind];
    if (value === undefined) continue;
    const since = kind === 'mails' && value ? ', mails_since = MAX(mails_since, unixepoch())' : '';
    statements.push(
      db
        .prepare(`UPDATE push_settings SET ${kind} = ?${since} WHERE user_id = ?`)
        .bind(value ? 1 : 0, userId),
    );
  }
  await db.batch(statements);
}

function ensureSettings(db: D1Database, userId: string): D1PreparedStatement {
  return db
    .prepare('INSERT OR IGNORE INTO push_settings (user_id, mails_since) VALUES (?, ?)')
    .bind(userId, nowSec());
}

function deviceAddress(subscription: StoredSubscription): string {
  if ('fid' in subscription) return `fcm:${subscription.fid}`;
  if ('deviceToken' in subscription) return `apns:${subscription.deviceToken}`;
  return subscription.endpoint;
}

/** Enregistre l'appareil de la session (un seul abonnement par session). Renouvelé à chaque ouverture. */
export async function saveSubscription(
  env: Bindings,
  userId: string,
  sessionId: string,
  subscription: StoredSubscription,
): Promise<void> {
  const db = env.DB;
  const id = await sha256Hex(deviceAddress(subscription));
  const dataEnc = await encryptJson(env, pushContext(userId), subscription);
  await db.batch([
    ensureSettings(db, userId),
    // Premier appareil : les mails déjà reçus ne sont pas annoncés.
    db
      .prepare(
        `UPDATE push_settings SET mails_since = MAX(mails_since, ?) WHERE user_id = ?
           AND NOT EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id = ?)`,
      )
      .bind(nowSec(), userId, userId),
    db
      .prepare('DELETE FROM push_subscriptions WHERE session_id = ? AND id <> ?')
      .bind(sessionId, id),
    db
      .prepare(
        `INSERT INTO push_subscriptions (id, user_id, session_id, data_enc, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET user_id = excluded.user_id, session_id = excluded.session_id,
           data_enc = excluded.data_enc, created_at = excluded.created_at`,
      )
      .bind(id, userId, sessionId, dataEnc, nowIso()),
    db
      .prepare(
        `DELETE FROM push_subscriptions WHERE user_id = ? AND id NOT IN
           (SELECT id FROM push_subscriptions WHERE user_id = ?
            ORDER BY id = ? DESC, created_at DESC LIMIT ${MAX_DEVICES})`,
      )
      .bind(userId, userId, id),
  ]);
}

export async function deleteSessionSubscription(db: D1Database, sessionId: string): Promise<void> {
  await db.prepare('DELETE FROM push_subscriptions WHERE session_id = ?').bind(sessionId).run();
}

export async function deleteSubscriptions(db: D1Database, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db
    .prepare('DELETE FROM push_subscriptions WHERE id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(ids))
    .run();
}

/** Appareils d'un compte actif ; `sessionId` : seulement celui de cette session. */
export async function listSubscriptions(
  env: Bindings,
  userId: string,
  sessionId?: string,
): Promise<{ id: string; subscription: StoredSubscription }[]> {
  const rows = await env.DB.prepare(
    `SELECT p.id, p.data_enc FROM push_subscriptions p
       JOIN users u ON u.id = p.user_id AND u.active = 1
      WHERE p.user_id = ? AND (?2 IS NULL OR p.session_id = ?2)`,
  )
    .bind(userId, sessionId ?? null)
    .all<{ id: string; data_enc: string }>();
  const devices = await Promise.all(
    rows.results.map(async (r) => ({
      id: r.id,
      // Illisible (ENCRYPTION_KEY changée) : l'appareil se réabonne à sa prochaine ouverture.
      subscription: await decryptJson<StoredSubscription>(
        env,
        pushContext(userId),
        r.data_enc,
      ).catch(() => null),
    })),
  );
  return devices.flatMap(({ id, subscription }) => (subscription ? [{ id, subscription }] : []));
}

/** Le compte a un appareil abonné et veut cette alerte. */
export async function wantsPush(db: D1Database, userId: string, kind: PushKind): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 FROM push_settings s WHERE s.user_id = ? AND s.${kind} = 1
         AND EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id = s.user_id)`,
    )
    .bind(userId)
    .first();
  return row !== null;
}

/** Comptes qui attendent un rappel du soir, avec leur fuseau et le jour du dernier rappel. */
export async function listReminderUsers(
  db: D1Database,
): Promise<{ user_id: string; timezone: string | null; reminder_date: string | null }[]> {
  const rows = await db
    .prepare(
      `SELECT s.user_id, t.timezone, s.reminder_date FROM push_settings s
         JOIN users u ON u.id = s.user_id AND u.active = 1
         LEFT JOIN user_settings t ON t.user_id = s.user_id
        WHERE s.reminder = 1 AND EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id = s.user_id)
        ORDER BY s.reminder_date`,
    )
    .all<{ user_id: string; timezone: string | null; reminder_date: string | null }>();
  return rows.results;
}

/** Réserve le rappel du jour : un seul envoi, même si deux crons se chevauchent. */
export async function claimReminder(db: D1Database, userId: string, day: string): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE push_settings SET reminder_date = ?1
        WHERE user_id = ?2 AND (reminder_date IS NULL OR reminder_date <> ?1)`,
    )
    .bind(day, userId)
    .run();
  return res.meta.changes > 0;
}
