import { Hono, type Context } from 'hono';
import {
  GMAIL_TRASH,
  keylessAnswersSchema,
  modifyThreadSchema,
  replyNeededSchema,
  sendMailSchema,
  syncMailSchema,
  type KeylessMailsResponse,
  type MailboxResponse,
  type MailMessage,
  type MailThreadDetail,
} from '@panel/shared';
import { createTask, toTask } from '../db/tasks';
import { withGoogle } from '../integrations/google/api';
import {
  getAttachment,
  getMetadata,
  getReplyContext,
  getThreadFull,
  modifyLabels,
  sendMail,
  type MailFull,
} from '../integrations/google/gmail';
import { contentDisposition } from '../lib/files';
import { gmailDisabled } from '../lib/google-config';
import { guardGoogle } from '../lib/google-errors';
import { badRequest, conflict, notFound, parseJson } from '../lib/http';
import { logEvent } from '../lib/logger';
import { auth, requireAuth } from '../lib/middleware';
import { appOrigin } from '../lib/origin';
import { enforceRateLimit } from '../lib/ratelimit';
import {
  applyThreadChange,
  ensureFresh,
  isVisible,
  readLabels,
  readThreads,
  refreshUnreadTotal,
  setReplyNeeded,
  syncGmailDirect,
  visibleIn,
} from '../services/gmail-sync';
import { analyzeMails, nextKeylessMails, saveKeylessAnswers } from '../services/mail-analysis';
import { fetchMailImage, RASTER_IMAGE, renderMailHtml } from '../services/mail-html';
import type { AppEnv } from '../types';

export const gmailRoutes = new Hono<AppEnv>();
gmailRoutes.use('*', requireAuth);
gmailRoutes.use('*', async (c, next) => {
  if (gmailDisabled(c.env))
    throw conflict('Gmail est désactivé sur cette instance', 'gmail_disabled');
  await next();
});

const GMAIL_ID = /^[A-Za-z0-9_-]{6,64}$/;
/** Libellés système modifiables depuis Panel (en plus de ceux de l'utilisateur). */
const EDITABLE_SYSTEM_LABELS = ['INBOX', 'UNREAD', GMAIL_TRASH];

function gmailId(raw: string): string {
  if (!GMAIL_ID.test(raw)) throw badRequest('Identifiant de mail invalide');
  return raw;
}

async function readMailbox(
  db: D1Database,
  userId: string,
  label: string,
): Promise<MailboxResponse> {
  const labels = await readLabels(db, userId);
  if (!labels.some((l) => l.id === label)) throw notFound('Libellé introuvable', 'unknown_label');
  return { labels, list: await readThreads(db, userId, label) };
}

/** Fichier servi sans jamais être interprété par le navigateur dans notre origine. */
const fileHeaders = (type: string) => ({
  'Content-Type': type,
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "sandbox; default-src 'none'",
  'Cache-Control': 'private, no-store',
});

/** Libellés et conversations du cache de métadonnées ; relus chez Google si absents ou anciens. */
gmailRoutes.get('/threads', async (c) => {
  const a = auth(c);
  const label = c.req.query('label') || 'INBOX';
  await guardGoogle(() => ensureFresh(c.env, a.userId, label));
  return c.json(await readMailbox(c.env.DB, a.userId, label));
});

async function toMessage(c: Context<AppEnv>, userId: string, m: MailFull): Promise<MailMessage> {
  return {
    id: m.id,
    fromName: m.fromName,
    fromAddr: m.fromAddr,
    replyTo: m.replyTo ?? m.fromAddr,
    to: m.toHeader,
    date: m.dateTs ? new Date(m.dateTs * 1000).toISOString() : null,
    unread: m.labelIds.includes('UNREAD'),
    sent: m.labelIds.includes('SENT'),
    html: await renderMailHtml(c.env, userId, m),
    attachments: m.attachments.map(({ partId, name, size }) => ({ partId, name, size })),
  };
}

/** Ouvre une conversation : les corps (format=full) sont lus à la demande et JAMAIS stockés. `label` : dossier ouvert. */
gmailRoutes.get('/threads/:id', async (c) => {
  const a = auth(c);
  const id = gmailId(c.req.param('id'));
  const all = (
    await guardGoogle(() =>
      withGoogle(c.env, a.userId, 'gmail', (token) => getThreadFull(token, id)),
    )
  )?.filter(isVisible);
  const mails = visibleIn(all ?? [], c.req.query('label') || 'INBOX', (m) => m.labelIds);
  if (!mails.length) throw notFound('Conversation introuvable');
  const messages: MailMessage[] = [];
  for (const m of mails) messages.push(await toMessage(c, a.userId, m));
  const body: MailThreadDetail = {
    id,
    subject: mails[0]!.subject,
    labelIds: [...new Set(mails.flatMap((m) => m.labelIds))],
    messages,
  };
  return c.json(body);
});

/** Archiver, changer de libellé, mettre à la corbeille ou en sortir, marquer lu / non lu : exige gmail.modify, activé séparément. */
gmailRoutes.post('/threads/:id/modify', async (c) => {
  const a = auth(c);
  const threadId = gmailId(c.req.param('id'));
  await enforceRateLimit(c.env.DB, `gmail:modify:${a.userId}`, 200, 600);
  const { add, remove, messageId } = await parseJson(c, modifyThreadSchema);
  const labels = await readLabels(c.env.DB, a.userId);
  const editable = new Set([
    ...EDITABLE_SYSTEM_LABELS,
    ...labels.filter((l) => l.kind === 'user').map((l) => l.id),
  ]);
  if ([...add, ...remove].some((l) => !editable.has(l))) {
    throw badRequest('Libellé non modifiable', 'invalid_label');
  }
  const target = { threadId, messageId };
  const found = await guardGoogle(() =>
    withGoogle(c.env, a.userId, 'gmail_modify', (token) =>
      modifyLabels(token, target, { add, remove }),
    ),
  );
  if (!found) throw notFound('Conversation introuvable');
  await applyThreadChange(c.env.DB, a.userId, target, { add, remove });
  if ([...add, ...remove].some((l) => EDITABLE_SYSTEM_LABELS.includes(l))) {
    // Simple compteur du tableau de bord : la modification, elle, a réussi.
    await withGoogle(c.env, a.userId, 'gmail', (token) =>
      refreshUnreadTotal(c.env.DB, a.userId, token),
    ).catch(() => undefined);
  }
  return c.json({ ok: true });
});

/** « Pas de réponse à donner », ou annulation : propre à Panel, rien n'est modifié dans Gmail. */
gmailRoutes.post('/threads/:id/reply', async (c) => {
  const a = auth(c);
  const threadId = gmailId(c.req.param('id'));
  const { needed } = await parseJson(c, replyNeededSchema);
  if (!(await setReplyNeeded(c.env.DB, a.userId, threadId, needed))) {
    throw notFound('Conversation introuvable');
  }
  return c.json({ ok: true });
});

/** Analyse les mails suivants avec l'IA reliée ; sans effet s'il n'y en a pas ou si elle est en pause. */
gmailRoutes.post('/replies/analyze', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `gmail:analyze:${a.userId}`, 30, 600);
  await analyzeMails(c.env, a.userId);
  return c.json(await readMailbox(c.env.DB, a.userId, 'INBOX'));
});

/** IA sans clé : requêtes que le navigateur enverra lui-même pour les mails suivants. */
gmailRoutes.post('/replies/keyless', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `gmail:keyless:${a.userId}`, 40, 600);
  const body: KeylessMailsResponse = { mails: await nextKeylessMails(c.env, a.userId) };
  return c.json(body);
});

/** IA sans clé : avis obtenus par le navigateur, vérifiés avant d'être enregistrés. */
gmailRoutes.post('/replies/keyless/answers', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `gmail:keyless-answers:${a.userId}`, 40, 600);
  await saveKeylessAnswers(c.env, a.userId, await parseJson(c, keylessAnswersSchema));
  return c.json(await readMailbox(c.env.DB, a.userId, 'INBOX'));
});

/** Pièce jointe, relue dans Gmail puis relayée en streaming. `inline=1` : image intégrée au contenu. */
gmailRoutes.get('/messages/:id/attachments/:partId', async (c) => {
  const a = auth(c);
  const id = gmailId(c.req.param('id'));
  const partId = c.req.param('partId');
  if (!/^\d+(\.\d+)*$/.test(partId)) throw badRequest('Fichier invalide', 'invalid_file');
  const file = await guardGoogle(() =>
    withGoogle(c.env, a.userId, 'gmail', (token) => getAttachment(token, id, partId)),
  );
  if (!file) throw notFound('Fichier introuvable');
  if (c.req.query('inline') === '1' && RASTER_IMAGE.test(file.mimeType)) {
    return new Response(file.body, { headers: fileHeaders(file.mimeType) });
  }
  return new Response(file.body, {
    headers: {
      ...fileHeaders('application/octet-stream'),
      'Content-Disposition': contentDisposition(file.name),
    },
  });
});

/** Relais des images distantes d'un mail (voir services/mail-html.ts). */
gmailRoutes.get('/image', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `gmail:image:${a.userId}`, 1000, 600);
  const image = await fetchMailImage(c.env, a.userId, c.req.query('t') ?? '', appOrigin(c));
  return new Response(image.body, { headers: fileHeaders(image.type) });
});

/** Mail → tâche (dédoublonnée par identifiant de mail). */
gmailRoutes.post('/messages/:id/task', async (c) => {
  const a = auth(c);
  const id = gmailId(c.req.param('id'));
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

/** Bouton « Synchroniser » : relit libellés et conversations chez Google, sans passer par le cache. */
gmailRoutes.post('/sync', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `sync:gmail:${a.userId}`, 20, 600);
  const { label } = await parseJson(c, syncMailSchema);
  await guardGoogle(() => syncGmailDirect(c.env, a.userId, label));
  return c.json(await readMailbox(c.env.DB, a.userId, label));
});

/** Envoi d'un mail : exige le scope gmail.send, activé séparément et explicitement. */
gmailRoutes.post('/send', async (c) => {
  const a = auth(c);
  await enforceRateLimit(c.env.DB, `gmail:send:${a.userId}`, 20, 3600);
  const { replyToMessageId, ...mail } = await parseJson(c, sendMailSchema);
  const res = await guardGoogle(async () => {
    const reply = replyToMessageId
      ? await withGoogle(c.env, a.userId, 'gmail', (token) =>
          getReplyContext(token, replyToMessageId),
        )
      : null;
    return withGoogle(c.env, a.userId, 'gmail_send', (token) => sendMail(token, mail, reply));
  });
  // Aucun contenu ni destinataire dans les logs.
  logEvent(c, { level: 'info', category: 'sync', event: 'gmail_sent', userId: a.userId });
  return c.json({ ok: true, id: res.id }, 201);
});
