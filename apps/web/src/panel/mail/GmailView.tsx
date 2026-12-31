/**
 * Gmail, calqué sur la messagerie d'EDP (Messaging.jsx) : mêmes fenêtres, Inbox d'EDP pour la liste, libellés
 * présentés comme des dossiers, une ligne par conversation.
 */
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { GMAIL_TRASH } from '@panel/shared';
import type { MailboxResponse, MailThread, MailThreadDetail } from '@panel/shared';
import { api, errorMessage } from '../../api';
import {
  FolderIcon,
  Inbox,
  RefreshIcon,
  SendIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Window,
  WindowContent,
  WindowHeader,
  WindowsContainer,
  WindowsLayout,
} from '../../edp/components';
import { mailHash, moveChange, parseMailHash, toEdpMail } from '../../edp/gmail-adapter';
import { useRefreshHandler } from '../mobile/refresh';
import { PanelEmpty, PanelError, useAction, useLoad } from '../ui';
import { ComposePopUp, PermissionPopUp, type Draft, type MailPermission } from './ComposePopUp';
import { FolderList } from './FolderList';
import { AppContext, GmailEdpContext } from './GmailEdpContext';
import { ThreadReader } from './ThreadReader';
import { analyzeNextMails } from './keylessAnalysis';
import { useNotify } from './useNotify';

const NO_THREADS: MailThread[] = [];

export function GmailView({
  canSend,
  canModify,
  edFolderLink,
  googleNotice,
}: {
  canSend: boolean;
  canModify: boolean;
  /** Lien vers la messagerie de l'établissement, affiché dans la liste des dossiers. */
  edFolderLink: ReactNode;
  /** Message affiché quand Gmail n'est pas disponible (Google désactivé, non connecté…). */
  googleNotice: ReactNode | null;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { isTabletLayout } = useContext(AppContext);
  const notify = useNotify();
  const hash = parseMailHash(location.hash);
  const selected = hash.thread;
  const [label, setLabel] = useState(hash.label ?? 'INBOX');
  // Lien vers une conversation d'un autre dossier (retour arrière, tableau de bord).
  if (hash.thread && (hash.label ?? 'INBOX') !== label) setLabel(hash.label ?? 'INBOX');

  const mailbox = useLoad(
    async () =>
      googleNotice
        ? null
        : api.get<MailboxResponse>(`/api/gmail/threads?label=${encodeURIComponent(label)}`),
    [label, !googleNotice],
  );
  const { data, setData } = mailbox;
  const labels = data?.labels ?? [];
  const list = data?.list.label === label ? data.list : null;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [permission, setPermission] = useState<MailPermission | null>(null);
  const [version, setVersion] = useState(0);
  const sync = useAction();

  const select = useCallback(
    (thread: string | null, folder = label) =>
      navigate(mailHash(folder, thread), { replace: true }),
    [navigate, label],
  );

  // Relit Google directement (jeton OAuth), sans passer par le cache du serveur ni celui de l'appareil.
  const { run: runSync } = sync;
  const syncNow = useCallback(
    () =>
      runSync(async () => {
        setData(await api.post<MailboxResponse>('/api/gmail/sync', { label }));
      }),
    [runSync, setData, label],
  );
  useRefreshHandler(async () => {
    if (!googleNotice) await syncNow();
  });

  const updateThreads = useCallback(
    (update: (threads: MailThread[]) => MailThread[]) =>
      setData((old) =>
        old ? { ...old, list: { ...old.list, threads: update(old.list.threads) } } : null,
      ),
    [setData],
  );

  /** Modification répercutée dans Gmail ; demande l'autorisation si elle n'est pas accordée. */
  const modify = async (
    thread: string,
    change: { add?: string[]; remove?: string[]; messageId?: string },
    done: () => void,
  ) => {
    if (!canModify) {
      setPermission('modify');
      // L'Inbox d'EDP a déjà noté la conversation comme non lue : on repart de la liste d'origine.
      updateThreads((threads) => [...threads]);
      return;
    }
    try {
      await api.post(`/api/gmail/threads/${encodeURIComponent(thread)}/modify`, change);
      done();
    } catch (err) {
      notify(errorMessage(err));
    }
  };

  const setUnread = (thread: string, unread: boolean) =>
    updateThreads((threads) => threads.map((t) => (t.id === thread ? { ...t, unread } : t)));

  // Une conversation ouverte est lue, comme chez EDP ; sans l'autorisation, à l'écran seulement.
  const handleOpened = (thread: MailThreadDetail) => {
    if (canModify && thread.messages.some((m) => m.unread)) {
      void modify(thread.id, { remove: ['UNREAD'] }, () => setUnread(thread.id, false));
    } else {
      setUnread(thread.id, false);
    }
  };

  const markAsUnread = (thread: string, messageId?: string) =>
    void modify(thread, { add: ['UNREAD'], messageId }, () => {
      setUnread(thread, true);
      select(null);
    });

  /** Déplace la conversation ouverte, puis relit la liste mise à jour par le serveur. */
  const moveSelected = (change: { add?: string[]; remove?: string[] }, message: string) => {
    if (!selected) return;
    void modify(selected, change, () => {
      select(null);
      notify(message);
      void mailbox.reload();
    });
  };

  /** « Pas de réponse à donner », ou annulation : propre à Panel, sans autorisation Google. */
  const setReplyNeeded = async (thread: string, needed: boolean) => {
    try {
      await api.post(`/api/gmail/threads/${encodeURIComponent(thread)}/reply`, { needed });
      notify(needed ? 'Mail de nouveau à répondre.' : 'Mail retiré des mails à répondre.');
      await mailbox.reload();
    } catch (err) {
      notify(errorMessage(err));
    }
  };

  // L'IA reliée analyse les mails par petits groupes ; la liste est remplacée après chacun.
  const analysisPending = Boolean(list?.analysisPending);
  useEffect(() => {
    if (!analysisPending) return;
    void api
      .post<MailboxResponse>('/api/gmail/replies/analyze')
      .then((next) => setData((old) => (!old || old.list.label === next.list.label ? next : old)))
      .catch(() => undefined);
  }, [analysisPending, data, setData]);

  // IA sans clé : le navigateur analyse les mails lui-même, au rythme permis par OVHcloud.
  const keylessPending = Boolean(list?.keylessPending);
  useEffect(() => {
    if (!keylessPending) return;
    const leave = new AbortController();
    void analyzeNextMails(leave.signal)
      .then((next) => {
        if (next) setData((old) => (!old || old.list.label === next.list.label ? next : old));
      })
      .catch(() => undefined);
    return () => leave.abort();
  }, [keylessPending, data, setData]);

  const mails = useMemo(
    () => (list?.threads ?? NO_THREADS).map((t) => toEdpMail(t, label)),
    [list, label],
  );
  const current = labels.find((l) => l.id === label);

  useEffect(() => {
    document.title = 'Gmail • Panel';
  }, []);

  return (
    <div id="messaging" className="panel-gmail">
      <GmailEdpContext mails={mails} folder={label} loaded={list !== null && !sync.busy}>
        <WindowsContainer name="gmail">
          <WindowsLayout direction="row" ultimateContainer={true}>
            <Window allowFullscreen={true} className="inbox-window">
              <WindowHeader className="inbox-window-header">
                {(labels.length > 0 || edFolderLink) && (
                  <Tooltip
                    className="folder-tooltip"
                    placement="bottom"
                    closeOnClickInside={isTabletLayout}
                    onClick={(e: React.MouseEvent) => e.stopPropagation()}
                  >
                    <TooltipTrigger>
                      {' '}
                      <FolderIcon className="folder-icon" alt="Dossiers" />{' '}
                    </TooltipTrigger>
                    <TooltipContent className="no-questionmark">
                      <h3>Dossiers</h3>
                      <FolderList
                        labels={labels}
                        selected={label}
                        onSelect={(id) => {
                          setLabel(id);
                          select(null, id);
                        }}
                      >
                        {edFolderLink && (
                          <li className="folder-button-container">{edFolderLink}</li>
                        )}
                      </FolderList>
                    </TooltipContent>
                  </Tooltip>
                )}
                <div className="MessagesTitle-container">
                  <h2 id="MessagesTitle" className="prevent-highlight">
                    {current?.name ?? (googleNotice ? 'Gmail' : 'Boîte de réception')}
                  </h2>
                </div>
                {!googleNotice && (
                  <>
                    <Tooltip
                      className="edit-folder-tooltip panel-mail-sync"
                      placement="bottom"
                      onClick={(e: React.MouseEvent) => e.stopPropagation()}
                    >
                      <TooltipTrigger>
                        <button
                          type="button"
                          className="panel-mail-header-button"
                          aria-label="Synchroniser"
                          disabled={sync.busy}
                          onClick={() => void syncNow()}
                        >
                          <RefreshIcon className="edit-folder-icon" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Synchroniser</TooltipContent>
                    </Tooltip>
                    <Tooltip
                      className="edit-folder-tooltip panel-mail-send"
                      placement="bottom"
                      onClick={(e: React.MouseEvent) => e.stopPropagation()}
                    >
                      <TooltipTrigger>
                        <button
                          type="button"
                          className="panel-mail-header-button"
                          aria-label="Envoyer un mail"
                          onClick={() =>
                            canSend
                              ? setDraft({ to: '', subject: '', body: '' })
                              : setPermission('send')
                          }
                        >
                          <SendIcon className="edit-folder-icon" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Envoyer un mail</TooltipContent>
                    </Tooltip>
                  </>
                )}
              </WindowHeader>
              <WindowContent>
                {googleNotice ?? (
                  <>
                    {(sync.error || list?.lastStatus === 'error') && (
                      <p className="panel-form-error panel-mail-error" role="alert">
                        {sync.error ?? 'La dernière synchronisation a échoué.'}
                      </p>
                    )}
                    {mailbox.error && !list ? (
                      <PanelError error={mailbox.error} onRetry={() => void mailbox.reload()} />
                    ) : (
                      <Inbox
                        key={label}
                        selectedMessage={selected}
                        setSelectedMessage={select}
                        selectedFolder={label}
                        fetchMessageMarkAsUnread={([id]: string[]) => {
                          const thread = list?.threads.find((t) => t.id === id);
                          if (thread) markAsUnread(thread.id, thread.lastMessageId);
                        }}
                      />
                    )}
                  </>
                )}
              </WindowContent>
            </Window>
            <Window growthFactor={3} className="message-content" allowFullscreen={true}>
              <WindowHeader className="message-reader-window-header">
                <h2>Message</h2>
              </WindowHeader>
              <WindowContent>
                {googleNotice ? (
                  <PanelEmpty>Gmail n’est pas disponible.</PanelEmpty>
                ) : selected ? (
                  <ThreadReader
                    key={selected}
                    id={selected}
                    label={label}
                    labels={labels}
                    version={version}
                    reply={list?.threads.find((t) => t.id === selected)}
                    onReplyNeeded={(needed) => void setReplyNeeded(selected, needed)}
                    onOpened={handleOpened}
                    onReply={(reply) => (canSend ? setDraft(reply) : setPermission('send'))}
                    onMove={(to) => moveSelected(moveChange(current, to), 'Conversation déplacée.')}
                    onArchive={() => moveSelected({ remove: ['INBOX'] }, 'Conversation archivée.')}
                    onUnarchive={() =>
                      moveSelected({ add: ['INBOX'] }, 'Conversation désarchivée.')
                    }
                    onDelete={() =>
                      moveSelected({ add: [GMAIL_TRASH] }, 'Conversation mise à la corbeille.')
                    }
                    onRestore={() =>
                      moveSelected(moveChange(current, 'INBOX'), 'Conversation restaurée.')
                    }
                    onMarkAsUnread={(messageId) => markAsUnread(selected, messageId)}
                  />
                ) : (
                  <div id="message-reader">
                    <p className="no-selected-message-placeholder">
                      Sélectionnez un message dans votre boîte de réception pour le visualiser ici
                    </p>
                  </div>
                )}
              </WindowContent>
            </Window>
          </WindowsLayout>
        </WindowsContainer>
      </GmailEdpContext>
      {draft && (
        <ComposePopUp
          initial={draft}
          onClose={() => setDraft(null)}
          onSent={() => {
            notify('Mail envoyé.');
            setVersion((v) => v + 1);
            // En arrière-plan : le mail est parti, la liste reste affichée.
            void api
              .post<MailboxResponse>('/api/gmail/sync', { label })
              .then(setData)
              .catch(() => undefined);
          }}
        />
      )}
      {permission && (
        <PermissionPopUp permission={permission} onClose={() => setPermission(null)} />
      )}
    </div>
  );
}
