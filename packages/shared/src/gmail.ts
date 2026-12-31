import { z } from 'zod';

export interface MailSummary {
  id: string;
  threadId: string | null;
  fromName: string | null;
  fromAddr: string | null;
  subject: string | null;
  /** ISO 8601 */
  date: string | null;
  unread: boolean;
}

/** Réponse attendue par le dernier message d'une conversation. */
export interface MailReply {
  /** Règles de filtrage, ou analyse par l'IA reliée dans les paramètres. */
  source: 'rules' | 'ai';
  /** Temps estimé pour écrire la réponse (IA uniquement). */
  minutes: number | null;
  /** Date limite indiquée dans le mail, AAAA-MM-JJ (IA uniquement). */
  dueDate: string | null;
}

/** Mail de l'accueil qui attend une réponse. */
export interface MailToReply extends MailSummary {
  reply: MailReply;
}

/** Dossier « Archivés » : Gmail n'a pas de libellé pour les conversations archivées. */
export const GMAIL_ARCHIVE = 'ARCHIVE';

/** Libellé Gmail de la corbeille : ses messages n'apparaissent dans aucun autre dossier. */
export const GMAIL_TRASH = 'TRASH';

export type MailLabelKind = 'inbox' | 'sent' | 'archive' | 'trash' | 'user';

export interface MailLabel {
  id: string;
  name: string;
  kind: MailLabelKind;
}

/** Conversation (fil Gmail) d'un libellé : une ligne de la liste. */
export interface MailThread {
  id: string;
  /** Dernier message du fil qui porte le libellé affiché. */
  lastMessageId: string;
  /** Expéditeur du dernier message reçu (destinataire dans les messages envoyés). */
  author: string | null;
  subject: string | null;
  /** ISO 8601 */
  date: string | null;
  unread: boolean;
  messageCount: number;
  hasAttachments: boolean;
  /** Réponse attendue (boîte de réception uniquement). */
  reply: MailReply | null;
  /** Marquée « Pas de réponse à donner » par l'utilisateur. */
  replyDismissed: boolean;
}

export interface MailThreadsResponse {
  label: string;
  threads: MailThread[];
  lastSyncAt: string | null;
  lastStatus: 'ok' | 'error' | null;
  lastError: string | null;
  /** Des mails attendent l'analyse de l'IA (`POST /api/gmail/replies/analyze`). */
  analysisPending: boolean;
  /** Des mails attendent l'IA sans clé, appelée par le navigateur ou l'application (`POST /api/gmail/replies/keyless`). */
  keylessPending?: boolean;
}

/** Libellés et conversations du dossier ouvert (affichage de la page et synchronisation). */
export interface MailboxResponse {
  labels: MailLabel[];
  list: MailThreadsResponse;
}

export interface MailAttachment {
  /** Position de la pièce jointe dans le mail (les identifiants de Gmail changent à chaque lecture). */
  partId: string;
  name: string;
  size: number;
}

export interface MailMessage {
  id: string;
  fromName: string | null;
  fromAddr: string | null;
  /** Adresse de réponse (`Reply-To`, sinon l'expéditeur). */
  replyTo: string | null;
  to: string | null;
  /** ISO 8601 */
  date: string | null;
  unread: boolean;
  /** Envoyé par l'utilisateur. */
  sent: boolean;
  /** HTML d'origine, images redirigées vers notre API ; assaini par le navigateur avant affichage. */
  html: string;
  attachments: MailAttachment[];
}

export interface MailThreadDetail {
  id: string;
  subject: string | null;
  labelIds: string[];
  /** Du plus ancien au plus récent. */
  messages: MailMessage[];
}

const gmailId = z.string().regex(/^[A-Za-z0-9_-]{2,128}$/);

export const modifyThreadSchema = z
  .object({
    add: z.array(gmailId).max(10).default([]),
    remove: z.array(gmailId).max(10).default([]),
    /** Limite la modification à un message du fil (« Marquer comme non lu »). */
    messageId: gmailId.optional(),
  })
  .refine((v) => v.add.length + v.remove.length > 0, 'Aucune modification demandée');

/** « Pas de réponse à donner » (`false`), ou annulation (`true`). */
export const replyNeededSchema = z.object({ needed: z.boolean() });

export const syncMailSchema = z.object({ label: gmailId.default('INBOX') });

export const sendMailSchema = z.object({
  to: z.string().trim().email().max(254),
  subject: z.string().trim().min(1).max(200),
  body: z.string().min(1).max(20000),
  /** Réponse : message auquel on répond, pour rester dans la même conversation. */
  replyToMessageId: gmailId.optional(),
});
