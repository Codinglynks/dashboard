import { bytesToB64Url } from '../../lib/crypto';
import { googleJson } from './api';

const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export interface MailMeta {
  id: string;
  threadId: string | null;
  fromName: string | null;
  fromAddr: string | null;
  subject: string | null;
  /** epoch secondes */
  dateTs: number | null;
  unread: boolean;
}

export interface MailFull extends MailMeta {
  to: string | null;
  /** Corps en texte brut (le HTML est converti : jamais de HTML renvoyé au navigateur). */
  text: string;
  hasHtmlOnly: boolean;
}

interface RawPart {
  mimeType?: string;
  filename?: string;
  body?: { data?: string; size?: number };
  parts?: RawPart[];
  headers?: { name: string; value: string }[];
}

interface RawMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: RawPart;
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

function toMeta(m: RawMessage): MailMeta {
  const from = parseFrom(header(m.payload, 'From'));
  const date = m.internalDate ? Math.floor(Number(m.internalDate) / 1000) : null;
  return {
    id: m.id,
    threadId: m.threadId ?? null,
    fromName: from.name,
    fromAddr: from.addr,
    subject: header(m.payload, 'Subject'),
    dateTs: date !== null && Number.isFinite(date) ? date : null,
    unread: (m.labelIds ?? []).includes('UNREAD'),
  };
}

export async function getProfile(token: string): Promise<{ historyId: string }> {
  const data = await googleJson<{ historyId?: string }>(token, `${BASE}/profile`);
  if (!data?.historyId) throw new Error('Profil Gmail inattendu');
  return { historyId: data.historyId };
}

/** Identifiants des derniers mails de la boîte de réception (messages.list). */
export async function listInbox(token: string, maxResults: number): Promise<string[]> {
  const q = new URLSearchParams({ maxResults: String(maxResults), labelIds: 'INBOX' });
  const data = await googleJson<{ messages?: { id: string }[] }>(token, `${BASE}/messages?${q}`);
  return (data?.messages ?? []).map((m) => m.id);
}

/** messages.get avec format=metadata : en-têtes seulement, jamais le corps. */
export async function getMetadata(token: string, id: string): Promise<MailMeta | null> {
  const q = new URLSearchParams({ format: 'metadata' });
  for (const h of ['From', 'Subject', 'Date']) q.append('metadataHeaders', h);
  try {
    const data = await googleJson<RawMessage>(
      token,
      `${BASE}/messages/${encodeURIComponent(id)}?${q}`,
    );
    return data ? toMeta(data) : null;
  } catch (err) {
    if (err instanceof Error && /Google API 404/.test(err.message)) return null;
    throw err;
  }
}

export async function getInboxUnreadTotal(token: string): Promise<number | null> {
  const data = await googleJson<{ messagesUnread?: number }>(token, `${BASE}/labels/INBOX`);
  return typeof data?.messagesUnread === 'number' ? data.messagesUnread : null;
}

export interface HistoryChanges {
  added: string[];
  deleted: string[];
  /** id → l'état « non lu » a changé */
  unreadChanged: Map<string, boolean>;
  historyId: string;
}

export class HistoryExpiredError extends Error {}

/** history.list : changements depuis `startHistoryId` (synchro incrémentale). */
export async function listHistory(token: string, startHistoryId: string): Promise<HistoryChanges> {
  const added = new Set<string>();
  const deleted = new Set<string>();
  const unreadChanged = new Map<string, boolean>();
  let pageToken: string | undefined;
  let historyId = startHistoryId;

  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({ startHistoryId, maxResults: '100' });
    for (const t of ['messageAdded', 'messageDeleted', 'labelAdded', 'labelRemoved']) {
      q.append('historyTypes', t);
    }
    if (pageToken) q.set('pageToken', pageToken);
    let data: {
      history?: {
        messagesAdded?: { message: RawMessage }[];
        messagesDeleted?: { message: RawMessage }[];
        labelsAdded?: { message: RawMessage; labelIds?: string[] }[];
        labelsRemoved?: { message: RawMessage; labelIds?: string[] }[];
      }[];
      historyId?: string;
      nextPageToken?: string;
    } | null;
    try {
      data = await googleJson(token, `${BASE}/history?${q}`);
    } catch (err) {
      // 404 : l'historique est trop ancien, il faut resynchroniser entièrement.
      if (err instanceof Error && /Google API 404/.test(err.message))
        throw new HistoryExpiredError();
      throw err;
    }
    for (const h of data?.history ?? []) {
      for (const a of h.messagesAdded ?? []) {
        if ((a.message.labelIds ?? []).includes('INBOX')) {
          added.add(a.message.id);
          deleted.delete(a.message.id);
        }
      }
      for (const d of h.messagesDeleted ?? []) {
        deleted.add(d.message.id);
        added.delete(d.message.id);
      }
      for (const l of h.labelsAdded ?? []) {
        if (l.labelIds?.includes('UNREAD')) unreadChanged.set(l.message.id, true);
      }
      for (const l of h.labelsRemoved ?? []) {
        if (l.labelIds?.includes('UNREAD')) unreadChanged.set(l.message.id, false);
      }
    }
    if (data?.historyId) historyId = data.historyId;
    pageToken = data?.nextPageToken;
    if (!pageToken) break;
  }
  return { added: [...added], deleted: [...deleted], unreadChanged, historyId };
}

function decodeB64Url(data: string): string {
  const bin = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function findPart(p: RawPart | undefined, mime: string): RawPart | undefined {
  if (!p) return undefined;
  if (p.mimeType === mime && p.body?.data) return p;
  for (const child of p.parts ?? []) {
    const found = findPart(child, mime);
    if (found) return found;
  }
  return undefined;
}

/** messages.get avec format=full : chargé uniquement à l'ouverture d'un mail, jamais stocké. */
export async function getFull(token: string, id: string): Promise<MailFull | null> {
  let data: RawMessage | null;
  try {
    data = await googleJson<RawMessage>(
      token,
      `${BASE}/messages/${encodeURIComponent(id)}?format=full`,
    );
  } catch (err) {
    if (err instanceof Error && /Google API 404/.test(err.message)) return null;
    throw err;
  }
  if (!data) return null;
  const plain = findPart(data.payload, 'text/plain');
  const html = findPart(data.payload, 'text/html');
  const text = plain?.body?.data
    ? decodeB64Url(plain.body.data)
    : html?.body?.data
      ? htmlToText(decodeB64Url(html.body.data))
      : '';
  return {
    ...toMeta(data),
    to: header(data.payload, 'To'),
    text: text.slice(0, 50_000),
    hasHtmlOnly: !plain && !!html,
  };
}

function encodeHeader(value: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(value)))}?=`;
}

/** Envoie un mail texte (gmail.send). Les en-têtes sont nettoyés contre l'injection de lignes. */
export async function sendMail(
  token: string,
  m: { to: string; subject: string; body: string },
): Promise<{ id: string }> {
  const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
  const bodyB64 = btoa(String.fromCharCode(...new TextEncoder().encode(m.body))).replace(
    /(.{76})/g,
    '$1\r\n',
  );
  const raw = [
    `To: ${clean(m.to)}`,
    `Subject: ${encodeHeader(clean(m.subject))}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    bodyB64,
  ].join('\r\n');
  const data = await googleJson<{ id: string }>(token, `${BASE}/messages/send`, {
    method: 'POST',
    body: { raw: bytesToB64Url(new TextEncoder().encode(raw)) },
  });
  if (!data?.id) throw new Error('Réponse Gmail inattendue');
  return { id: data.id };
}
