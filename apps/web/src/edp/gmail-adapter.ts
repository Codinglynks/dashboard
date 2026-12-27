/**
 * Conversations Gmail → messages et dossiers attendus par l'Inbox et le MessageReader d'EDP (`sortedMessages`,
 * `messageFolders`).
 */
import type { MailLabel, MailThread } from '@panel/shared';
import { replyDetails } from '../format';

export interface EdpMail {
  id: string;
  folderId: string;
  from: { civilite: string; nom: string };
  subject: string;
  date: string | null;
  read: boolean;
  /** L'Inbox n'affiche que leur présence ; leurs noms sont connus à l'ouverture. */
  files: { name: string }[];
  content: null;
  /** « À répondre », avec la date limite et le temps estimés par l'IA. */
  panelBadge?: string;
  panelBadgeClass?: string;
}

/** Une conversation est une ligne : nom de l'expéditeur, puis nombre de messages s'il y en a plusieurs. */
export function toEdpMail(thread: MailThread, label: string): EdpMail {
  const reply = thread.reply ? replyDetails(thread.reply) : null;
  const author = thread.author ?? 'Expéditeur inconnu';
  return {
    id: thread.id,
    folderId: label,
    from: {
      civilite: '',
      nom: thread.messageCount > 1 ? `${author} (${thread.messageCount})` : author,
    },
    subject: thread.subject || '(sans objet)',
    date: thread.date,
    read: !thread.unread,
    files: thread.hasAttachments ? [{ name: '' }] : [],
    content: null,
    panelBadge: reply ? ['À répondre', reply.label].filter(Boolean).join(' • ') : undefined,
    panelBadgeClass: reply?.soon ? undefined : 'panel-badge-high',
  };
}

/** Libellés à ajouter et à retirer pour déplacer une conversation, comme « Déplacer vers » de Gmail. */
export function moveChange(from: MailLabel | undefined, to: string) {
  // Rien à retirer d'« Archivés » (absence de libellé) ni de « Envoyés » (géré par Gmail).
  const removable = from && ['inbox', 'trash', 'user'].includes(from.kind) && from.id !== to;
  return { add: [to], remove: removable ? [from.id] : [] };
}

/** `#<libellé>-<conversation>`, comme `#<dossier>-<message>` d'EDP ; sans libellé : boîte de réception. */
export function parseMailHash(hash: string): { label: string | null; thread: string | null } {
  // Patch notes ouvertes par-dessus la page : ce n'est pas une conversation.
  if (hash === '#patch-notes') return { label: null, thread: null };
  const value = decodeURIComponent(hash.slice(1));
  const cut = value.lastIndexOf('-');
  return { label: value.slice(0, Math.max(cut, 0)) || null, thread: value.slice(cut + 1) || null };
}

export function mailHash(label: string, thread: string | null): string {
  return thread ? `#${encodeURIComponent(`${label}-${thread}`)}` : '#';
}

/** Contenu tel que l'attend `EncodedHTMLDiv` d'EDP : HTML échappé puis encodé en base64 (UTF-8). */
export function encodeHtml(html: string): string {
  const escaped = html.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let binary = '';
  for (const byte of new TextEncoder().encode(escaped)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** « Re: … », sans l'ajouter deux fois. */
export function replySubject(subject: string | null): string {
  return /^\s*re\s*:/i.test(subject ?? '') ? subject! : `Re: ${subject ?? ''}`.trim();
}
