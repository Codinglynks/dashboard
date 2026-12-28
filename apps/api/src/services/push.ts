/**
 * Notifications push : nouvelles notes, nouveaux devoirs et nouveaux mails trouvés par le cron, rappel du soir. Rien
 * n'est envoyé pour une synchro demandée depuis l'application, où l'utilisateur voit déjà le résultat.
 */
import {
  PUSH_REMINDER_HOUR,
  type PushKind,
  type PushMessage,
  type PushStatus,
} from '@panel/shared';
import type { Bindings } from '../env';
import {
  claimReminder,
  deleteSubscriptions,
  getPushSettings,
  listReminderUsers,
  listSubscriptions,
  wantsPush,
} from '../db/push';
import type { StoredSubscription } from '../db/push';
import { DEFAULT_SETTINGS } from '../db/settings';
import type { EdGrade, EdHomework } from '../integrations/ecoledirecte';
import { apnsKey, apnsToken, sendApns } from '../lib/apns';
import { decryptJson, encryptJson } from '../lib/crypto';
import { fcmAccessToken, fcmAccount, sendFcm } from '../lib/fcm';
import { nowIso, nowSec } from '../lib/http';
import { writeLog } from '../lib/logger';
import { addDays, isValidTimeZone, localDateStr, zonedToUtcMs, longDay } from '../lib/time';
import { encryptPayload, generateVapidKeys, sendWebPush, type VapidKeys } from '../lib/webpush';
import { fetchUpcomingHomework } from './ed';
import { BULK_LABELS } from './mail-replies';

/** Ligne d'`app_state` qui garde les clés VAPID. */
export const VAPID_KEY = 'vapid';
export const VAPID_CONTEXT = 'push-vapid';
const DAY_SEC = 86400;
/** Dernière heure d'envoi du rappel : au-delà, on ne dérange plus. */
const REMINDER_LAST_HOUR = 21;
/** Une note plus ancienne (saisie tardive, retour d'une note retirée) n'est plus une nouveauté. */
const GRADE_MAX_AGE_DAYS = 60;
/** Web Push : abonnement supprimé par le navigateur, ou créé avec une autre clé VAPID. */
const GONE = [403, 404, 410];

async function readVapidKeys(
  env: Bindings,
): Promise<{ raw: string; keys: VapidKeys | null } | null> {
  const row = await env.DB.prepare('SELECT value FROM app_state WHERE key = ?')
    .bind(VAPID_KEY)
    .first<{ value: string }>();
  if (!row) return null;
  const keys = await decryptJson<VapidKeys>(env, VAPID_CONTEXT, row.value).catch(() => null);
  return { raw: row.value, keys };
}

/**
 * Clés VAPID de l'instance, créées au premier besoin et gardées chiffrées : rien à configurer. Illisibles
 * (ENCRYPTION_KEY changée), elles sont remplacées ; les appareils se réabonnent à leur prochaine ouverture.
 */
export async function vapidKeys(env: Bindings): Promise<VapidKeys> {
  const stored = await readVapidKeys(env);
  if (stored?.keys) return stored.keys;
  const value = await encryptJson(env, VAPID_CONTEXT, await generateVapidKeys());
  // Deux premières requêtes simultanées : la première écrite l'emporte.
  await env.DB.prepare(
    `INSERT INTO app_state (key, value, updated_at) VALUES (?1, ?2, ?3)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
       WHERE app_state.value = ?4`,
  )
    .bind(VAPID_KEY, value, nowIso(), stored?.raw ?? '')
    .run();
  const saved = await readVapidKeys(env);
  if (!saved?.keys) throw new Error('Clés VAPID illisibles');
  return saved.keys;
}

export async function getPushStatus(env: Bindings, userId: string): Promise<PushStatus> {
  return {
    publicKey: (await vapidKeys(env)).publicKey,
    settings: await getPushSettings(env.DB, userId),
    fcm: fcmAccount(env) !== null,
    apns: apnsKey(env) !== null,
  };
}

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/** Envoi vers chaque type d'appareil ; les clés et les jetons ne sont lus que si l'un d'eux en a besoin. */
async function deliverer(
  env: Bindings,
  devices: { subscription: StoredSubscription }[],
  ttlSec: number,
): Promise<(subscription: StoredSubscription, payload: string) => Promise<number>> {
  const account = fcmAccount(env);
  const token =
    account && devices.some((d) => 'fid' in d.subscription)
      ? await fcmAccessToken(env, account).catch(() => null)
      : null;
  const apple = apnsKey(env);
  const appleToken =
    apple && devices.some((d) => 'deviceToken' in d.subscription)
      ? await apnsToken(env, apple).catch(() => null)
      : null;
  const vapid = devices.some((d) => 'endpoint' in d.subscription) ? await vapidKeys(env) : null;
  return async (subscription, payload) => {
    if ('endpoint' in subscription) {
      return sendWebPush(vapid!, subscription, payload, { ttlSec, subject: subscription.origin });
    }
    const encrypt = () => encryptPayload(new TextEncoder().encode(payload), subscription.keys);
    if ('deviceToken' in subscription) {
      return apple && appleToken
        ? sendApns(apple, appleToken, subscription, await encrypt(), ttlSec)
        : 0;
    }
    if (!account || !token) return 0;
    return sendFcm(account, token, subscription.fid, await encrypt(), ttlSec);
  };
}

/**
 * Envoie une notification aux appareils du compte (ou à celui de `sessionId`) et oublie ceux qui n'existent plus.
 * Renvoie le nombre d'appareils servis.
 */
export async function sendPush(
  env: Bindings,
  userId: string,
  kind: PushKind | 'test',
  message: PushMessage,
  opts: { ttlSec?: number; sessionId?: string } = {},
): Promise<number> {
  const devices = await listSubscriptions(env, userId, opts.sessionId);
  if (devices.length === 0) return 0;
  const deliver = await deliverer(env, devices, opts.ttlSec ?? DAY_SEC);
  const payload = JSON.stringify({
    ...message,
    title: cut(message.title, 100),
    body: cut(message.body, 400),
  } satisfies PushMessage);
  const statuses = await Promise.all(
    devices.map(({ subscription }) => deliver(subscription, payload).catch(() => 0)),
  );
  await deleteSubscriptions(
    env.DB,
    devices
      .filter(({ subscription }, i) =>
        // Firebase et Apple : un 403 vient de la configuration du serveur, pas de l'appareil (lib/fcm.ts, lib/apns.ts).
        'endpoint' in subscription ? GONE.includes(statuses[i]!) : statuses[i] === 410,
      )
      .map((d) => d.id),
  );
  const sent = statuses.filter((s) => s >= 200 && s < 300).length;
  // Le contenu n'est jamais journalisé.
  await writeLog(env.DB, {
    level: sent === devices.length ? 'info' : 'warn',
    category: 'sync',
    event: 'push_sent',
    userId,
    detail: { kind, sent, statuses },
  });
  return sent;
}

/** Une notification ratée ne doit pas interrompre la synchro des autres comptes. */
async function guarded(env: Bindings, userId: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (err) {
    await writeLog(env.DB, {
      level: 'error',
      category: 'sync',
      event: 'push_failed',
      userId,
      detail: { name: err instanceof Error ? err.name : 'unknown' },
    });
  }
}

const unique = (values: string[]) => [...new Set(values)].join(', ');

/** `-` à la place de l'index : l'application ouvre la page pour l'élève affiché en dernier. */
const page = (name: string) => `/app/-/${name}`;

/** Le barème et la valeur ne sont pas affichés : la notification peut être lue sur l'écran verrouillé. */
export function gradesMessage(grades: Pick<EdGrade, 'subject' | 'title'>[]): PushMessage {
  const [first] = grades;
  return {
    title: grades.length === 1 ? 'Nouvelle note' : `${grades.length} nouvelles notes`,
    body:
      grades.length === 1
        ? [first!.subject, first!.title].filter(Boolean).join(' : ')
        : unique(grades.map((g) => g.subject)),
    url: page('grades'),
  };
}

export async function notifyNewGrades(
  env: Bindings,
  userId: string,
  grades: EdGrade[],
): Promise<void> {
  await guarded(env, userId, async () => {
    const oldest = new Date(Date.now() - GRADE_MAX_AGE_DAYS * DAY_SEC * 1000)
      .toISOString()
      .slice(0, 10);
    const recent = grades.filter((g) => !g.date || g.date >= oldest);
    if (recent.length === 0 || !(await wantsPush(env.DB, userId, 'grades'))) return;
    await sendPush(env, userId, 'grades', gradesMessage(recent));
  });
}

export function homeworkMessage(
  homework: Pick<EdHomework, 'subject' | 'dueDate' | 'test'>[],
): PushMessage {
  const [first] = homework;
  const noun = homework.every((h) => h.test) ? 'contrôle' : 'devoir';
  return {
    title: homework.length === 1 ? `Nouveau ${noun}` : `${homework.length} nouveaux ${noun}s`,
    body:
      homework.length === 1
        ? `${first!.subject} : pour le ${longDay(first!.dueDate)}`
        : unique(homework.map((h) => h.subject)),
    url: page('homeworks'),
  };
}

export async function notifyNewHomework(
  env: Bindings,
  userId: string,
  homework: EdHomework[],
): Promise<void> {
  await guarded(env, userId, async () => {
    // Déjà coché : l'élève l'a vu avant le passage du cron.
    const todo = homework.filter((h) => !h.done);
    if (todo.length === 0 || !(await wantsPush(env.DB, userId, 'homework'))) return;
    await sendPush(env, userId, 'homework', homeworkMessage(todo));
  });
}

interface NewMail {
  from: string;
  subject: string;
}

export function mailsMessage(mails: NewMail[]): PushMessage {
  const [first] = mails;
  return {
    title: mails.length === 1 ? first!.from : `${mails.length} nouveaux mails`,
    body: mails.length === 1 ? first!.subject || '(sans objet)' : unique(mails.map((m) => m.from)),
    url: page('gmail'),
  };
}

/**
 * Mails arrivés dans la boîte de réception depuis la dernière annonce et toujours non lus. Comparés à une date et
 * non au résultat de la synchro : le cache a pu être mis à jour entre-temps par l'application ouverte.
 */
export async function notifyNewMails(env: Bindings, userId: string): Promise<void> {
  await guarded(env, userId, async () => {
    if (!(await wantsPush(env.DB, userId, 'mails'))) return;
    const rows = (
      await env.DB.prepare(
        `SELECT m.from_name, m.from_addr, m.subject, m.date_ts, m.unread, m.label_ids, s.mails_since
           FROM push_settings s JOIN gmail_messages m ON m.user_id = s.user_id
          WHERE s.user_id = ? AND m.date_ts > s.mails_since
          ORDER BY m.date_ts DESC`,
      )
        .bind(userId)
        .all<{
          from_name: string | null;
          from_addr: string | null;
          subject: string | null;
          date_ts: number;
          unread: number;
          label_ids: string;
          mails_since: number;
        }>()
    ).results;
    const [latest] = rows;
    if (!latest) return;
    const claimed = await env.DB.prepare(
      'UPDATE push_settings SET mails_since = ? WHERE user_id = ? AND mails_since = ?',
    )
      .bind(latest.date_ts, userId, latest.mails_since)
      .run();
    if (claimed.meta.changes === 0) return;
    const mails = rows.filter((m) => {
      const labels = JSON.parse(m.label_ids) as string[];
      return (
        m.unread &&
        // Gmail tout juste relié, ou cron resté arrêté : seuls les mails du jour sont une nouveauté.
        m.date_ts > nowSec() - DAY_SEC &&
        labels.includes('INBOX') &&
        !labels.some((l) => BULK_LABELS.includes(l))
      );
    });
    if (mails.length === 0) return;
    await sendPush(
      env,
      userId,
      'mails',
      mailsMessage(
        mails.map((m) => ({
          from: m.from_name || m.from_addr || 'Expéditeur inconnu',
          subject: m.subject ?? '',
        })),
      ),
    );
  });
}

/** Contrôles, devoirs et tâches du lendemain ; `null` : rien à rappeler. */
export function reminderMessage(homework: EdHomework[], tasks: string[]): PushMessage | null {
  const todo = homework.filter((h) => !h.done);
  // Un contrôle se rappelle même coché : « Effectué » veut dire révisé.
  const tests = homework.filter((h) => h.test);
  const others = todo.filter((h) => !h.test);
  const lines = [
    tests.length > 0 &&
      `${tests.length > 1 ? 'Contrôles' : 'Contrôle'} : ${unique(tests.map((h) => h.subject))}`,
    others.length > 0 && `Devoirs : ${unique(others.map((h) => h.subject))}`,
    tasks.length > 0 && `${tasks.length > 1 ? 'Tâches' : 'Tâche'} : ${unique(tasks)}`,
  ].filter((l) => l !== false);
  if (lines.length === 0) return null;
  return { title: 'Pour demain', body: lines.join('\n'), url: page('homeworks'), tag: 'reminder' };
}

async function remind(env: Bindings, userId: string, tomorrow: string, tz: string): Promise<void> {
  const homework = (await fetchUpcomingHomework(env, userId)).filter((h) => h.dueDate === tomorrow);
  const range = [tomorrow, addDays(tomorrow, 1)].map((day) =>
    new Date(zonedToUtcMs(day, '00:00', tz)).toISOString(),
  );
  // Une tâche dérivée d'un devoir (source `ecoledirecte`) ferait doublon avec lui.
  const tasks = await env.DB.prepare(
    `SELECT title FROM tasks WHERE user_id = ? AND status <> 'done' AND source <> 'ecoledirecte'
        AND calendar_state IS NOT 'removing'
        AND unixepoch(due_at) >= unixepoch(?) AND unixepoch(due_at) < unixepoch(?)
      ORDER BY due_at LIMIT 20`,
  )
    .bind(userId, ...range)
    .all<{ title: string }>();
  const message = reminderMessage(
    homework,
    tasks.results.map((t) => t.title),
  );
  if (message) await sendPush(env, userId, 'reminder', message, { ttlSec: 5 * 3600 });
}

/**
 * Rappel du soir, une fois par jour et par compte, à partir de `PUSH_REMINDER_HOUR` dans son fuseau. Au plus
 * `limit` comptes par passage (limite de sous-requêtes). Renvoie le nombre de comptes traités.
 */
export async function runReminders(env: Bindings, limit: number): Promise<number> {
  const now = Date.now();
  let handled = 0;
  for (const user of await listReminderUsers(env.DB)) {
    if (handled >= limit) break;
    const tz =
      user.timezone && isValidTimeZone(user.timezone) ? user.timezone : DEFAULT_SETTINGS.timezone;
    const today = localDateStr(now, tz);
    const hour = Math.floor((now - zonedToUtcMs(today, '00:00', tz)) / 3600_000);
    if (hour < PUSH_REMINDER_HOUR || hour > REMINDER_LAST_HOUR) continue;
    if (user.reminder_date === today || !(await claimReminder(env.DB, user.user_id, today))) {
      continue;
    }
    handled++;
    await guarded(env, user.user_id, () => remind(env, user.user_id, addDays(today, 1), tz));
  }
  return handled;
}
