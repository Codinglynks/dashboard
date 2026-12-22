import { GMAIL_ARCHIVE, GMAIL_TRASH } from '@panel/shared';
import { b64UrlToBytes, bytesToB64, bytesToB64Url } from '../../lib/crypto';
import { GoogleApiError, googleFetch, googleJson } from './api';

const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export interface MailMeta {
  id: string;
  threadId: string | null;
  fromName: string | null;
  fromAddr: string | null;
  /** Premier destinataire (nom, sinon adresse). */
  to: string | null;
  subject: string | null;
  /** epoch secondes */
  dateTs: number | null;
  labelIds: string[];
  hasAttachments: boolean;
  toAddrs: string[];
  ccAddrs: string[];
  /** Liste de diffusion ou envoi automatique, d'après les en-têtes. */
  automated: boolean;
  /** Début du texte fourni par Gmail : jamais enregistré. */
  snippet: string;
}

export interface MailPart {
  partId: string;
  name: string;
  mimeType: string;
  size: number;
  /** Content-ID sans chevrons, pour les images intégrées (`cid:`). */
  contentId: string | null;
}

export interface MailFull extends MailMeta {
  /** En-tête `To` complet. */
  toHeader: string | null;
  replyTo: string | null;
  html: string | null;
  text: string | null;
  attachments: MailPart[];
  /** Images intégrées au contenu, non listées comme pièces jointes. */
  inlineImages: MailPart[];
}

interface RawPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: RawPart[];
  headers?: { name: string; value: string }[];
}

interface RawMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  internalDate?: string;
  snippet?: string;
  payload?: RawPart;
}

/** Exécute un appel et renvoie null si Google répond 404 (mail ou fil supprimé). */
async function orNull<T>(fn: () => Promise<T | null>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof GoogleApiError && err.status === 404) return null;
    throw err;
  }
}

export function parseFrom(value: string | null): { name: string | null; addr: string | null } {
  if (!value) return { name: null, addr: null };
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(value);
  if (m) return { name: m[1]?.trim() || null, addr: m[2]?.trim() ?? null };
  return { name: null, addr: value.trim() };
}

function header(p: RawPart | undefined, name: string): string | null {
  return p?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? null;
}

/** Première adresse d'un en-tête `To` (les virgules entre guillemets ne séparent pas). */
function firstRecipient(value: string | null): string | null {
  const first = value ? (/^(?:"[^"]*"|[^,])+/.exec(value)?.[0] ?? null) : null;
  const { name, addr } = parseFrom(first);
  return name ?? addr;
}

/** Adresses d'un en-tête `To` ou `Cc`. */
function addresses(value: string | null): string[] {
  return (value?.match(/(?:"[^"]*"|[^,])+/g) ?? [])
    .map((v) => parseFrom(v).addr)
    .filter((a): a is string => Boolean(a?.includes('@')));
}

function isAutomated(p: RawPart | undefined): boolean {
  const auto = header(p, 'Auto-Submitted');
  return (
    header(p, 'List-Unsubscribe') !== null ||
    header(p, 'List-Id') !== null ||
    /^\s*(bulk|list|junk)\b/i.test(header(p, 'Precedence') ?? '') ||
    (auto !== null && !/^\s*no\b/i.test(auto))
  );
}

/** Gmail échappe le HTML de l'extrait. */
const decodeSnippet = (s: string) =>
  s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** Fichiers d'un mail ; une image avec Content-ID est intégrée au contenu, sauf mention contraire. */
function listFiles(p: RawPart | undefined): (MailPart & { inline: boolean })[] {
  if (!p) return [];
  const own: (MailPart & { inline: boolean })[] = [];
  const contentId = header(p, 'Content-ID')?.replace(/^<|>$/g, '') ?? null;
  const mimeType = (p.mimeType ?? '').toLowerCase();
  if (p.filename || (contentId && mimeType.startsWith('image/'))) {
    const attached = /^\s*attachment/i.test(header(p, 'Content-Disposition') ?? '');
    own.push({
      partId: p.partId || '0',
      name: p.filename || 'image',
      mimeType,
      size: p.body?.size ?? 0,
      contentId,
      inline: contentId !== null && mimeType.startsWith('image/') && !attached,
    });
  }
  return [...own, ...(p.parts ?? []).flatMap(listFiles)];
}

function toMeta(m: RawMessage): MailMeta {
  const from = parseFrom(header(m.payload, 'From'));
  const date = m.internalDate ? Math.floor(Number(m.internalDate) / 1000) : null;
  return {
    id: m.id,
    threadId: m.threadId ?? null,
    fromName: from.name,
    fromAddr: from.addr,
    to: firstRecipient(header(m.payload, 'To')),
    subject: header(m.payload, 'Subject'),
    dateTs: date !== null && Number.isFinite(date) ? date : null,
    labelIds: m.labelIds ?? [],
    hasAttachments: listFiles(m.payload).some((f) => !f.inline),
    toAddrs: addresses(header(m.payload, 'To')),
    ccAddrs: addresses(header(m.payload, 'Cc')),
    automated: isAutomated(m.payload),
    snippet: decodeSnippet(m.snippet ?? ''),
  };
}

export async function getProfile(token: string): Promise<{ historyId: string }> {
  const data = await googleJson<{ historyId?: string }>(token, `${BASE}/profile`);
  if (!data?.historyId) throw new Error('Profil Gmail inattendu');
  return { historyId: data.historyId };
}

export interface GmailLabel {
  id: string;
  name: string;
}

/** Libellés créés par l'utilisateur, sans ceux qu'il a masqués dans Gmail (labels.list). */
export async function listUserLabels(token: string): Promise<GmailLabel[]> {
  const data = await googleJson<{
    labels?: { id: string; name: string; type?: string; labelListVisibility?: string }[];
  }>(token, `${BASE}/labels`);
  return (data?.labels ?? [])
    .filter((l) => l.type === 'user' && l.labelListVisibility !== 'labelHide')
    .map((l) => ({ id: l.id, name: l.name }));
}

/** Identifiants des dernières conversations d'un libellé (threads.list). */
export async function listThreads(
  token: string,
  label: string,
  maxResults: number,
): Promise<string[]> {
  const q = new URLSearchParams({ maxResults: String(maxResults) });
  if (label === GMAIL_ARCHIVE) q.set('q', '-in:inbox -in:sent -in:drafts');
  else q.set('labelIds', label);
  if (label === GMAIL_TRASH) q.set('includeSpamTrash', 'true');
  const data = await googleJson<{ threads?: { id: string }[] }>(token, `${BASE}/threads?${q}`);
  return (data?.threads ?? []).map((t) => t.id);
}

/** Champs demandés pour les métadonnées : en-têtes et noms de fichiers, jamais `body.data`. */
const META_FIELDS = (() => {
  const leaf = 'partId,filename,mimeType,headers';
  const parts = `${leaf},parts(${leaf},parts(${leaf},parts(${leaf})))`;
  return `id,messages(id,threadId,labelIds,internalDate,snippet,payload(${parts}))`;
})();

/** threads.get limité aux métadonnées de chaque message ; null si le fil n'existe plus. */
export async function getThreadMeta(token: string, id: string): Promise<MailMeta[] | null> {
  const q = new URLSearchParams({ format: 'full', fields: META_FIELDS });
  const data = await orNull(() =>
    googleJson<{ messages?: RawMessage[] }>(
      token,
      `${BASE}/threads/${encodeURIComponent(id)}?${q}`,
    ),
  );
  return data ? (data.messages ?? []).map(toMeta) : null;
}

/** En-têtes d'un seul mail (format=metadata), jamais le corps. */
async function getHeaders(token: string, id: string, names: string[]): Promise<RawMessage | null> {
  const q = new URLSearchParams({ format: 'metadata' });
  for (const h of names) q.append('metadataHeaders', h);
  return orNull(() =>
    googleJson<RawMessage>(token, `${BASE}/messages/${encodeURIComponent(id)}?${q}`),
  );
}

export async function getMetadata(token: string, id: string): Promise<MailMeta | null> {
  const data = await getHeaders(token, id, ['From', 'Subject', 'Date']);
  return data ? toMeta(data) : null;
}

export interface ReplyContext {
  threadId: string | null;
  messageId: string | null;
  references: string | null;
}

/** Ce qu'il faut pour qu'une réponse reste dans la conversation du mail `id`. */
export async function getReplyContext(token: string, id: string): Promise<ReplyContext | null> {
  const data = await getHeaders(token, id, ['Message-ID', 'References']);
  if (!data) return null;
  return {
    threadId: data.threadId ?? null,
    messageId: header(data.payload, 'Message-ID'),
    references: header(data.payload, 'References'),
  };
}

export async function getInboxUnreadTotal(token: string): Promise<number | null> {
  const data = await googleJson<{ messagesUnread?: number }>(token, `${BASE}/labels/INBOX`);
  return typeof data?.messagesUnread === 'number' ? data.messagesUnread : null;
}

export interface LabelChange {
  messageId: string;
  threadId: string | null;
  add: string[];
  remove: string[];
}

export interface HistoryChanges {
  /** Fils dont un message a été ajouté ou supprimé : à relire. */
  threads: string[];
  /** Changements de libellés, dans l'ordre où ils ont eu lieu. */
  labels: LabelChange[];
  historyId: string;
}

/** Historique trop ancien ou trop long : il faut resynchroniser entièrement. */
export class HistoryExpiredError extends Error {}

/** history.list : changements depuis `startHistoryId` (synchro incrémentale). */
export async function listHistory(token: string, startHistoryId: string): Promise<HistoryChanges> {
  const threads = new Set<string>();
  const labels: LabelChange[] = [];
  let pageToken: string | undefined;
  let historyId = startHistoryId;

  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({ startHistoryId, maxResults: '100' });
    for (const t of ['messageAdded', 'messageDeleted', 'labelAdded', 'labelRemoved']) {
      q.append('historyTypes', t);
    }
    if (pageToken) q.set('pageToken', pageToken);
    const data = await orNull(() =>
      googleJson<{
        history?: {
          messagesAdded?: { message: RawMessage }[];
          messagesDeleted?: { message: RawMessage }[];
          labelsAdded?: { message: RawMessage; labelIds?: string[] }[];
          labelsRemoved?: { message: RawMessage; labelIds?: string[] }[];
        }[];
        historyId?: string;
        nextPageToken?: string;
      }>(token, `${BASE}/history?${q}`),
    );
    if (!data) throw new HistoryExpiredError();
    for (const h of data.history ?? []) {
      for (const { message } of [...(h.messagesAdded ?? []), ...(h.messagesDeleted ?? [])]) {
        threads.add(message.threadId ?? message.id);
      }
      for (const l of h.labelsAdded ?? []) {
        labels.push({
          messageId: l.message.id,
          threadId: l.message.threadId ?? null,
          add: l.labelIds ?? [],
          remove: [],
        });
      }
      for (const l of h.labelsRemoved ?? []) {
        labels.push({
          messageId: l.message.id,
          threadId: l.message.threadId ?? null,
          add: [],
          remove: l.labelIds ?? [],
        });
      }
    }
    if (data.historyId) historyId = data.historyId;
    pageToken = data.nextPageToken;
    if (!pageToken) return { threads: [...threads], labels, historyId };
  }
  throw new HistoryExpiredError();
}

function decodeText(data: string): string {
  return new TextDecoder().decode(b64UrlToBytes(data));
}

function findText(p: RawPart | undefined, mime: string): string | null {
  if (!p) return null;
  if (p.mimeType === mime && p.body?.data && !p.filename) return decodeText(p.body.data);
  for (const child of p.parts ?? []) {
    const found = findText(child, mime);
    if (found !== null) return found;
  }
  return null;
}

function toFull(m: RawMessage): MailFull {
  const html = findText(m.payload, 'text/html');
  const files = listFiles(m.payload);
  // Une image intégrée que le contenu ne cite pas serait invisible : elle est listée comme pièce jointe.
  const shown = (f: MailPart & { inline: boolean }) =>
    f.inline && f.contentId !== null && (html ?? '').includes(`cid:${f.contentId}`);
  return {
    ...toMeta(m),
    toHeader: header(m.payload, 'To'),
    replyTo: parseFrom(header(m.payload, 'Reply-To')).addr,
    html,
    text: findText(m.payload, 'text/plain'),
    attachments: files.filter((f) => !shown(f)),
    inlineImages: files.filter(shown),
  };
}

/** Conversation complète : chargée uniquement à l'ouverture, jamais stockée. */
export async function getThreadFull(token: string, id: string): Promise<MailFull[] | null> {
  const data = await orNull(() =>
    googleJson<{ messages?: RawMessage[] }>(
      token,
      `${BASE}/threads/${encodeURIComponent(id)}?format=full`,
    ),
  );
  return data ? (data.messages ?? []).map(toFull) : null;
}

/** Mail complet, lu pour l'analyse par l'IA et jamais stocké ; null s'il n'existe plus. */
export async function getMessageFull(token: string, id: string): Promise<MailFull | null> {
  const data = await orNull(() =>
    googleJson<RawMessage>(token, `${BASE}/messages/${encodeURIComponent(id)}?format=full`),
  );
  return data ? toFull(data) : null;
}

function findPart(p: RawPart | undefined, partId: string): RawPart | null {
  if (!p) return null;
  if ((p.partId || '0') === partId && !p.parts?.length) return p;
  for (const child of p.parts ?? []) {
    const found = findPart(child, partId);
    if (found) return found;
  }
  return null;
}

/**
 * attachments.get répond en JSON (`{"size":…,"data":"<base64url>"}`, 35 Mo pour un fichier de 25 Mo) :
 * le champ `data` est décodé au fil de l'eau pour ne jamais tenir le fichier entier en mémoire.
 */
export function decodeAttachmentStream(
  body: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  let buffer = '';
  let state: 'before' | 'data' | 'after' = 'before';
  const decoder = new TextDecoder();
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (state === 'after') return;
        buffer += decoder.decode(chunk, { stream: true });
        if (state === 'before') {
          const m = /"data"\s*:\s*"/.exec(buffer);
          if (!m) return;
          buffer = buffer.slice(m.index + m[0].length);
          state = 'data';
        }
        const end = buffer.indexOf('"');
        const usable = end >= 0 ? end : buffer.length - (buffer.length % 4);
        if (usable > 0) controller.enqueue(b64UrlToBytes(buffer.slice(0, usable)));
        buffer = buffer.slice(usable);
        if (end >= 0) state = 'after';
      },
      flush(controller) {
        if (state !== 'after') controller.error(new Error('Pièce jointe Gmail incomplète'));
      },
    }),
  );
}

export interface AttachmentContent {
  name: string;
  mimeType: string;
  size: number | null;
  body: ReadableStream<Uint8Array> | Uint8Array;
}

export async function getAttachment(
  token: string,
  messageId: string,
  partId: string,
): Promise<AttachmentContent | null> {
  const url = `${BASE}/messages/${encodeURIComponent(messageId)}`;
  const message = await orNull(() => googleJson<RawMessage>(token, `${url}?format=full`));
  const part = findPart(message?.payload, partId);
  if (!part) return null;
  const meta = {
    name: part.filename || 'fichier',
    mimeType: (part.mimeType ?? '').toLowerCase(),
    size: part.body?.size ?? null,
  };
  if (part.body?.data) return { ...meta, body: b64UrlToBytes(part.body.data) };
  if (!part.body?.attachmentId) return null;
  const res = await googleFetch(
    token,
    `${url}/attachments/${encodeURIComponent(part.body.attachmentId)}`,
  );
  return res.body ? { ...meta, body: decodeAttachmentStream(res.body) } : null;
}

/** Ajoute / retire des libellés d'une conversation, ou d'un seul de ses messages (gmail.modify). */
export async function modifyLabels(
  token: string,
  target: { threadId: string; messageId?: string },
  change: { add: string[]; remove: string[] },
): Promise<boolean> {
  const path = target.messageId
    ? `messages/${encodeURIComponent(target.messageId)}`
    : `threads/${encodeURIComponent(target.threadId)}`;
  const res = await orNull(() =>
    googleFetch(token, `${BASE}/${path}/modify`, {
      method: 'POST',
      body: { addLabelIds: change.add, removeLabelIds: change.remove },
    }),
  );
  return res !== null;
}

function encodeHeader(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return `=?UTF-8?B?${bytesToB64(new TextEncoder().encode(value))}?=`;
}

/** Envoie un mail texte (gmail.send). Les en-têtes sont nettoyés contre l'injection de lignes. */
export async function sendMail(
  token: string,
  m: { to: string; subject: string; body: string },
  reply?: ReplyContext | null,
): Promise<{ id: string }> {
  const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
  const bodyB64 = bytesToB64(new TextEncoder().encode(m.body)).replace(/(.{76})/g, '$1\r\n');
  const messageId = reply?.messageId ? clean(reply.messageId) : null;
  const raw = [
    `To: ${clean(m.to)}`,
    `Subject: ${encodeHeader(clean(m.subject))}`,
    ...(messageId
      ? [
          `In-Reply-To: ${messageId}`,
          `References: ${clean(`${reply?.references ?? ''} ${messageId}`)}`,
        ]
      : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    bodyB64,
  ].join('\r\n');
  const data = await googleJson<{ id: string }>(token, `${BASE}/messages/send`, {
    method: 'POST',
    body: {
      raw: bytesToB64Url(new TextEncoder().encode(raw)),
      ...(reply?.threadId ? { threadId: reply.threadId } : {}),
    },
  });
  if (!data?.id) throw new Error('Réponse Gmail inattendue');
  return { id: data.id };
}
