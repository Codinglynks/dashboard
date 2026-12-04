import { Hono } from 'hono';
import { sendMailSchema, type MailDetail } from '@panel/shared';
import { getSyncState } from '../db/sync';
import { createTask, toTask } from '../db/tasks';
import { withGoogle } from '../integrations/google/api';
import { getFull, getMetadata, sendMail } from '../integrations/google/gmail';
import { gmailDisabled } from '../lib/google-config';
import { guardGoogle } from '../lib/google-errors';
import { badRequest, conflict, notFound, parseJson } from '../lib/http';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { enforceRateLimit } from '../lib/ratelimit';
import { readCachedMail, syncGmail } from '../services/gmail-sync';
import type { AppEnv } from '../types';

export const gmailRoutes = new Hono<AppEnv>();
gmailRoutes.use('*', requireAuth);
gmailRoutes.use('*', async (c, next) => {
  if (gmailDisabled(c.env))
    throw conflict('Gmail est désactivé sur cette instance', 'gmail_disabled');
  await next();
});

const MESSAGE_ID = /^[A-Za-z0-9_-]{6,64}$/;
const STALE_AFTER_MS = 5 * 60_000;

function messageId(raw: string): string {
  if (!MESSAGE_ID.test(raw)) throw badRequest('Identifiant de mail invalide');
  return raw;
}

/** Liste depuis le cache de métadonnées ; resynchronise si absent, ancien ou `refresh=1`. */
gmailRoutes.get('/messages', async (c) => {
  const a = auth(c);
  const unreadOnly = c.req.query('unread') === '1';
  const limit = Math.max(1, Math.min(Number(c.req.query('limit') ?? 20) || 20, 50));
  const state = await getSyncState(c.env.DB, a.userId, 'gmail');
  const stale =
    !state?.last_sync_at ||
    state.last_status === 'error' ||
    Date.now() - Date.parse(state.last_sync_at) > STALE_AFTER_MS;
  if (c.req.query('refresh') === '1') {
    await enforceRateLimit(c.env.DB, `sync:gmail:${a.userId}`, 20, 600);
  }
  if (stale || c.req.query('refresh') === '1') {
    await guardGoogle(() => syncGmail(c.env, a.userId));
  }
  return c.json(await readCachedMail(c.env.DB, a.userId, { unreadOnly, limit }));
});

/** Ouvre un mail : le corps (format=full) est lu à la demande et JAMAIS stocké. */
gmailRoutes.get('/messages/:id', async (c) => {
  const a = auth(c);
  const id = messageId(c.req.param('id'));
  const mail = await guardGoogle(() =>
    withGoogle(c.env, a.userId, 'gmail', (token) => getFull(token, id)),
  );
  if (!mail) throw notFound('Mail introuvable');
  const body: MailDetail = {
    id: mail.id,
    threadId: mail.threadId,
    fromName: mail.fromName,
    fromAddr: mail.fromAddr,
    subject: mail.subject,
    date: mail.dateTs ? new Date(mail.dateTs * 1000).toISOString() : null,
    unread: mail.unread,
    to: mail.to,
    text: mail.text,
    hasHtmlOnly: mail.hasHtmlOnly,
  };
  return c.json(body);
});

/** Mail → tâche (dédoublonnée par identifiant de mail). */
gmailRoutes.post('/messages/:id/task', async (c) => {
  const a = auth(c);
  const id = messageId(c.req.param('id'));
  const existing = await c.env.DB.prepare(
    "SELECT * FROM tasks WHERE user_id = ? AND source = 'gmail' AND source_ref = ?",
  )
    .bind(a.userId, id)
    .first<Parameters<typeof toTask>[0]>();
  if (existing) return c.json({ task: toTask(existing), created: false });

  const meta = await guardGoogle(() =>
    withGoogle(c.env, a.userId, 'gmail', (token) => getMetadata(token, id)),
  );
  if (!meta) throw notFound('Mail introuvable');
  const sender = meta.fromName ?? meta.fromAddr ?? 'expéditeur inconnu';
  const task = await createTask(
    c.env.DB,
    a.userId,
    {
      title: (meta.subject?.trim() || '(sans objet)').slice(0, 200),
      description: `Mail de ${sender}`,
      priority: 'normal',
      status: 'todo',
    },
    {
      source: 'gmail',
      sourceRef: id,
      sourceUrl: `https://mail.google.com/mail/u/0/#inbox/${id}`,
    },
  );
  return c.json({ task: toTask(task), created: true }, 201);
});

gmailRoutes.post('/sync', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `sync:gmail:${a.userId}`, 20, 600);
  const result = await guardGoogle(() => syncGmail(c.env, a.userId));
  return c.json({ ok: true, ...result });
});

/** Envoi d'un mail : exige le scope gmail.send, activé séparément et explicitement. */
gmailRoutes.post('/send', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `gmail:send:${a.userId}`, 20, 3600);
  const input = await parseJson(c, sendMailSchema);
  const res = await guardGoogle(() =>
    withGoogle(c.env, a.userId, 'gmail_send', (token) => sendMail(token, input)),
  );
  // Aucun contenu ni destinataire dans les logs.
  logEvent(c, { level: 'info', category: 'sync', event: 'gmail_sent', userId: a.userId });
  return c.json({ ok: true, id: res.id }, 201);
});
