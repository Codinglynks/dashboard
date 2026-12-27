/** Lecture d'une conversation Gmail : structure et classes du MessageReader d'EDP, un bloc par message. */
import { useContext, useEffect, useState } from 'react';
import { GMAIL_TRASH } from '@panel/shared';
import type {
  MailAttachment,
  MailLabel,
  MailMessage,
  MailThread,
  MailThreadDetail,
  Task,
} from '@panel/shared';
import { api, errorMessage } from '../../api';
import {
  ArchiveIcon,
  DeleteIcon,
  DownloadIcon,
  DropDownArrow,
  EncodedHTMLDiv,
  FolderIcon,
  HomeworksIcon,
  InboxIcon,
  MarkAsUnreadIcon,
  MessageReader,
  MessagingIcon,
  PrintIcon,
  ScrollShadedDiv,
  SendIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../../edp/components';
import { encodeHtml, replySubject, toEdpMail } from '../../edp/gmail-adapter';
import { MailCheckIcon } from '../icons';
import { PanelError, useLoad } from '../ui';
import type { Draft } from './ComposePopUp';
import { FolderList } from './FolderList';
import { AppContext, GmailEdpContext } from './GmailEdpContext';
import { useNotify } from './useNotify';

/** Fonds sur lesquels EDP ajuste le contraste des mails (MessageReader.jsx). */
const READER_BACKGROUND = { dark: [72, 72, 102], light: [200, 200, 240] };

/** Date au format des messages d'EDP (Inbox.jsx, MessageReader.jsx). */
const fmtMailDate = (date: string) =>
  new Date(date).toLocaleDateString('fr-FR', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

async function download(messageId: string, file: MailAttachment): Promise<void> {
  const res = await fetch(
    `/api/gmail/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(file.partId)}`,
    { credentials: 'same-origin' },
  );
  if (!res.ok) throw new Error('Téléchargement impossible');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function printMessages(): void {
  const printWindow = window.open('', '_blank');
  if (!printWindow) return;
  printWindow.document.title = 'Impression';
  printWindow.document.body.innerHTML = [
    ...document.querySelectorAll('#message-reader .message-content'),
  ]
    .map((el) => el.innerHTML)
    .join('<hr>');
  printWindow.print();
}

function Action({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip className="action-button-main">
      <TooltipTrigger>
        <button type="button" className="action-button" aria-label={label} onClick={onClick}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export interface ThreadReaderProps {
  id: string;
  label: string;
  labels: MailLabel[];
  /** Change après l'envoi d'une réponse : la conversation est relue. */
  version: number;
  /** Ligne de la liste : réponse attendue, ou retirée par l'utilisateur. */
  reply?: Pick<MailThread, 'reply' | 'replyDismissed'>;
  onReplyNeeded: (needed: boolean) => void;
  onOpened: (thread: MailThreadDetail) => void;
  onReply: (draft: Draft) => void;
  onMove: (label: string) => void;
  onArchive: () => void;
  onUnarchive: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onMarkAsUnread: (messageId: string) => void;
}

export function ThreadReader({
  id,
  label,
  labels,
  version,
  reply,
  onReplyNeeded,
  onOpened,
  onReply,
  onMove,
  onArchive,
  onUnarchive,
  onDelete,
  onRestore,
  onMarkAsUnread,
}: ThreadReaderProps) {
  const { actualDisplayTheme, useUserSettings } = useContext(AppContext);
  const streamerMode = Boolean(useUserSettings().get('isStreamerModeEnabled'));
  const thread = useLoad(
    () =>
      api.get<MailThreadDetail>(
        `/api/gmail/threads/${encodeURIComponent(id)}?label=${encodeURIComponent(label)}`,
      ),
    [id, label, version],
  );
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [spoiler, setSpoiler] = useState(streamerMode);
  const notify = useNotify();

  const data = thread.data;
  useEffect(() => {
    if (data) onOpened(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par lecture
  }, [data]);

  if (thread.error) {
    return (
      <div id="message-reader">
        <PanelError error={thread.error} onRetry={() => void thread.reload()} />
      </div>
    );
  }
  if (!data) {
    return <LoadingReader id={id} label={label} />;
  }

  const mask = (name: string) => (streamerMode ? '-'.repeat(name.length) : name);
  const author = (m: MailMessage) => mask(m.fromName ?? m.fromAddr ?? 'Expéditeur inconnu');
  const last = data.messages.at(-1)!;
  const several = data.messages.length > 1;
  const isOpen = (m: MailMessage) => toggled[m.id] ?? (m === last || m.unread);
  const received = data.messages.findLast((m) => !m.sent);
  const files = data.messages.flatMap((m) =>
    m.attachments.map((file) => ({ messageId: m.id, file })),
  );
  const inInbox = data.labelIds.includes('INBOX');
  const createTask = async () => {
    try {
      const res = await api.post<{ task: Task; created: boolean }>(
        `/api/gmail/messages/${encodeURIComponent((received ?? last).id)}/task`,
      );
      notify(res.created === false ? 'Une tâche existe déjà pour ce mail.' : 'Tâche créée.');
    } catch (err) {
      notify(errorMessage(err));
    }
  };

  const content = (m: MailMessage) => (
    <EncodedHTMLDiv
      className={`message-content${spoiler ? ' spoiler' : ''}`}
      backgroundColor={
        actualDisplayTheme === 'dark' ? READER_BACKGROUND.dark : READER_BACKGROUND.light
      }
    >
      {encodeHtml(m.html)}
    </EncodedHTMLDiv>
  );

  return (
    <div id="message-reader">
      <div className="message-container">
        <div className="email-header">
          <p className="author">{[...new Set(data.messages.map(author))].join(', ')}</p>
          <h3>{data.subject || '(sans objet)'}</h3>
          <p className="send-date">
            {several ? `${data.messages.length} messages` : last.date && fmtMailDate(last.date)}
          </p>
        </div>
        <hr />
        <ScrollShadedDiv className="message-content-container" key={id}>
          {spoiler && (
            <div className="reveal-spoiler-container">
              <h3>Streamer Mode activé</h3>
              <span>
                <p>
                  Le contenu de ce message pourrait contenir des informations personnelles
                  sensibles.
                </p>
                <p>Cliquez sur Continuer pour afficher le message.</p>
              </span>
              <button type="button" className="reveal-spoiler" onClick={() => setSpoiler(false)}>
                Continuer
              </button>
            </div>
          )}
          {several
            ? data.messages.map((m) => (
                <article key={m.id} className="panel-mail-message">
                  <button
                    type="button"
                    className="panel-mail-message-toggle"
                    aria-expanded={isOpen(m)}
                    onClick={() => setToggled((t) => ({ ...t, [m.id]: !isOpen(m) }))}
                  >
                    <span className="author">{author(m)}</span>
                    <span className="send-date">{m.date && fmtMailDate(m.date)}</span>
                    <DropDownArrow className="panel-mail-message-arrow" />
                  </button>
                  {isOpen(m) && content(m)}
                </article>
              ))
            : content(last)}
        </ScrollShadedDiv>
        <hr />
        <div className="email-footer">
          <ScrollShadedDiv enableSideShadows={true} className="scroll-footer-div">
            <ul className="attachments-container">
              {files.length > 0 ? (
                files.map(({ messageId, file }) => (
                  <li key={`${messageId}-${file.partId}`}>
                    <button
                      type="button"
                      className="attachment"
                      onClick={() =>
                        void download(messageId, file).catch(() =>
                          notify('Le téléchargement a échoué.'),
                        )
                      }
                    >
                      <DownloadIcon className="download-icon" />
                      {file.name}
                    </button>
                  </li>
                ))
              ) : (
                <li className="no-attatchemnts-messages">
                  <p>Aucun fichier joint</p>
                </li>
              )}
            </ul>
          </ScrollShadedDiv>
          <div className="actions-container">
            <Action label="Imprimer" onClick={printMessages}>
              <PrintIcon />
            </Action>
            <Tooltip className="action-button-main" closeOnClickInside={true}>
              <TooltipTrigger>
                <button type="button" className="action-button" aria-label="Changer de dossier">
                  <FolderIcon />
                </button>
              </TooltipTrigger>
              <TooltipContent className="no-questionmark">
                <h3>Changer De Dossier</h3>
                <FolderList
                  labels={labels.filter((l) => l.kind === 'inbox' || l.kind === 'user')}
                  selected={label}
                  lockSelected={true}
                  onSelect={onMove}
                />
              </TooltipContent>
            </Tooltip>
            {label === GMAIL_TRASH ? (
              <Action label="Restaurer" onClick={onRestore}>
                <InboxIcon />
              </Action>
            ) : inInbox ? (
              <Action label="Archiver" onClick={onArchive}>
                <ArchiveIcon />
              </Action>
            ) : (
              <Action label="Désarchiver" onClick={onUnarchive}>
                <InboxIcon />
              </Action>
            )}
            {label !== GMAIL_TRASH && (
              <Action label="Supprimer" onClick={onDelete}>
                <DeleteIcon />
              </Action>
            )}
            <Action
              label="Marquer comme non lu"
              onClick={() => onMarkAsUnread((received ?? last).id)}
            >
              <MarkAsUnreadIcon />
            </Action>
            {reply?.reply && (
              <Action label="Pas de réponse à donner" onClick={() => onReplyNeeded(false)}>
                <MailCheckIcon />
              </Action>
            )}
            {reply?.replyDismissed && (
              <Action label="Remettre à répondre" onClick={() => onReplyNeeded(true)}>
                <MessagingIcon />
              </Action>
            )}
            <Action label="Créer une tâche" onClick={() => void createTask()}>
              <HomeworksIcon />
            </Action>
            <Action
              label="Répondre"
              onClick={() =>
                onReply({
                  to: (last.sent ? firstAddress(last.to) : last.replyTo) ?? '',
                  subject: replySubject(data.subject),
                  body: '',
                  replyToMessageId: last.id,
                })
              }
            >
              <SendIcon />
            </Action>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Première adresse d'un en-tête `To`. */
function firstAddress(to: string | null): string | null {
  return /[^\s<>,"]+@[^\s<>,"]+/.exec(to ?? '')?.[0] ?? null;
}

/** Chargement : le MessageReader d'EDP avec un message sans contenu, boutons inactifs. */
function LoadingReader({ id, label }: { id: string; label: string }) {
  const { useUserData } = useContext(AppContext);
  const listed = (useUserData('sortedMessages').get() as { id: string }[]).find((m) => m.id === id);
  const [placeholder] = useState(() => [
    toEdpMail(
      {
        id,
        lastMessageId: id,
        author: '',
        subject: ' ',
        date: null,
        unread: false,
        messageCount: 1,
        hasAttachments: false,
        reply: null,
        replyDismissed: false,
      },
      label,
    ),
  ]);
  const reader = (
    <div className="panel-mail-loading" inert={true} role="status" aria-label="Chargement…">
      <MessageReader selectedMessage={id} />
    </div>
  );
  return listed ? (
    reader
  ) : (
    <GmailEdpContext mails={placeholder} folder={label} loaded={true}>
      {reader}
    </GmailEdpContext>
  );
}
