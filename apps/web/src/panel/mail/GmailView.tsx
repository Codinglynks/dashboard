/**
 * Dossier « Gmail » de la messagerie : mêmes fenêtres et mêmes styles que l'Inbox et le MessageReader d'EDP.
 *  - liste des mails synchronisés (`/api/gmail/messages`), recherche, non lus en évidence ;
 *  - lecture (`/api/gmail/messages/:id`) : le backend ne renvoie que du texte brut (jamais de HTML, donc ni
 *    script ni pixel de suivi), affiché tel quel ;
 *  - mail → tâche, synchronisation, et rédaction / envoi si la permission `gmail.send` est accordée.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { MailDetail, MailListResponse, Task } from '@panel/shared';
import { api, errorMessage } from '../../api';
import {
  Button,
  FolderIcon,
  HomeworksIcon,
  OpenInTab,
  ScrollShadedDiv,
  SendIcon,
  TextInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Window,
  WindowContent,
  WindowHeader,
  WindowsContainer,
  WindowsLayout,
} from '../../edp/components';
import { fmtDateTime } from '../../format';
import { useRefreshHandler } from '../mobile/refresh';
import {
  PanelEmpty,
  PanelError,
  PanelLoading,
  PanelModal,
  PanelTextArea,
  useAction,
  useLoad,
} from '../ui';

function MailReader({
  id,
  canSend,
  onReply,
}: {
  id: string;
  canSend: boolean;
  onReply: (mail: MailDetail) => void;
}) {
  const mail = useLoad(
    () => api.get<MailDetail>(`/api/gmail/messages/${encodeURIComponent(id)}`),
    [id],
  );
  const action = useAction();
  const [notice, setNotice] = useState<string | null>(null);
  const navigate = useNavigate();

  if (mail.loading) return <PanelLoading />;
  if (mail.error || !mail.data)
    return <PanelError error={mail.error} onRetry={() => void mail.reload()} />;
  const m = mail.data;

  return (
    <div className="message-container">
      <div className="email-header">
        <p className="author">{m.fromName ? `${m.fromName} <${m.fromAddr ?? ''}>` : m.fromAddr}</p>
        <h3>{m.subject || '(sans objet)'}</h3>
        <p className="send-date">{m.date ? fmtDateTime(m.date) : ''}</p>
      </div>
      <hr />
      <ScrollShadedDiv className="message-content-container">
        <div className="message-content panel-mail-text">
          {m.text ||
            (m.hasHtmlOnly ? 'Ce mail ne contient pas de texte lisible.' : '(message vide)')}
        </div>
      </ScrollShadedDiv>
      <hr />
      <div className="email-footer">
        <div className="panel-mail-notice" role="status">
          {action.error ?? notice}
        </div>
        <div className="actions-container">
          <Tooltip className="action-button-main">
            <TooltipTrigger>
              <button
                type="button"
                className="action-button"
                aria-label="Créer une tâche"
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    const res = await api.post<{ task: Task; created: boolean }>(
                      `/api/gmail/messages/${encodeURIComponent(m.id)}/task`,
                    );
                    setNotice(
                      res.created === false
                        ? 'Une tâche existe déjà pour ce mail.'
                        : 'Tâche créée.',
                    );
                  })
                }
              >
                <HomeworksIcon />
              </button>
            </TooltipTrigger>
            <TooltipContent>Créer une tâche à partir de ce mail</TooltipContent>
          </Tooltip>
          {notice && (
            <Tooltip className="action-button-main">
              <TooltipTrigger>
                <button
                  type="button"
                  className="action-button"
                  aria-label="Voir les tâches"
                  onClick={() => navigate('../tasks')}
                >
                  <OpenInTab />
                </button>
              </TooltipTrigger>
              <TooltipContent>Voir les tâches</TooltipContent>
            </Tooltip>
          )}
          {canSend && m.fromAddr && (
            <Tooltip className="action-button-main">
              <TooltipTrigger>
                <button
                  type="button"
                  className="action-button"
                  aria-label="Répondre"
                  onClick={() => onReply(m)}
                >
                  <SendIcon />
                </button>
              </TooltipTrigger>
              <TooltipContent>Répondre par mail</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  );
}

interface Draft {
  to: string;
  subject: string;
  body: string;
}

function ComposePopUp({ initial, onClose }: { initial: Draft; onClose: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [sent, setSent] = useState(false);
  const action = useAction();
  const set = (k: keyof Draft) => (v: string) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <PanelModal className="panel-compose-pop-up" onClose={onClose}>
      <h2>Nouveau mail</h2>
      {sent ? (
        <p className="panel-muted" role="status">
          Mail envoyé.
        </p>
      ) : (
        <form
          className="panel-form"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api.post('/api/gmail/send', draft);
              setSent(true);
            });
          }}
        >
          <label className="panel-field">
            <span>Destinataire</span>
            <TextInput
              textType="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              placeholder="adresse@exemple.fr"
              value={draft.to}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => set('to')(e.target.value)}
              isRequired={true}
            />
          </label>
          <label className="panel-field">
            <span>Objet</span>
            <TextInput
              textType="text"
              placeholder="Objet"
              enterKeyHint="next"
              value={draft.subject}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => set('subject')(e.target.value)}
              isRequired={true}
              maxLength={200}
            />
          </label>
          <label className="panel-field">
            <span>Message</span>
            <PanelTextArea
              rows={8}
              maxLength={20000}
              required
              value={draft.body}
              onChange={(e) => set('body')(e.target.value)}
            />
          </label>
          {action.error && <p className="panel-form-error">{action.error}</p>}
          <div className="panel-pop-up-buttons">
            <Button onClick={onClose}>Annuler</Button>
            <Button
              buttonType="submit"
              state={action.busy ? 'submitting' : ''}
              disabled={action.busy}
            >
              Envoyer
            </Button>
          </div>
        </form>
      )}
    </PanelModal>
  );
}

export function GmailView({
  canSend,
  edFolderLink,
  googleNotice,
}: {
  canSend: boolean;
  /** Lien vers la messagerie École Directe, affiché dans la liste des dossiers. */
  edFolderLink: ReactNode;
  /** Message affiché quand Gmail n'est pas disponible (Google désactivé, non connecté…). */
  googleNotice: ReactNode | null;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const list = useLoad(() => api.get<MailListResponse>('/api/gmail/messages'), []);
  const [search, setSearch] = useState('');
  const [compose, setCompose] = useState<Draft | null>(null);
  const sync = useAction();
  useRefreshHandler(async () => {
    await api.post('/api/gmail/sync');
    await list.reload();
  });
  const selected = location.hash.length > 1 ? decodeURIComponent(location.hash.slice(1)) : null;

  // Le mail ouvert est marqué comme lu dans la liste.
  const setListData = list.setData;
  useEffect(() => {
    if (!selected) return;
    setListData((old) =>
      old
        ? {
            ...old,
            messages: old.messages.map((m) => (m.id === selected ? { ...m, unread: false } : m)),
          }
        : old!,
    );
  }, [selected, setListData]);

  const messages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (list.data?.messages ?? []).filter(
      (m) =>
        !q || [m.subject, m.fromName, m.fromAddr].some((v) => (v ?? '').toLowerCase().includes(q)),
    );
  }, [list.data, search]);

  return (
    <div id="messaging" className="panel-gmail">
      <WindowsContainer name="gmail">
        <WindowsLayout direction="row" ultimateContainer={true}>
          <Window allowFullscreen={true} className="inbox-window">
            <WindowHeader className="inbox-window-header">
              {edFolderLink && (
                <Tooltip
                  className="folder-tooltip"
                  placement="bottom"
                  onClick={(e: React.MouseEvent) => e.stopPropagation()}
                >
                  <TooltipTrigger>
                    <FolderIcon className="folder-icon" alt="Dossiers" />
                  </TooltipTrigger>
                  <TooltipContent className="no-questionmark">
                    <h3>Dossiers</h3>
                    <ul className="folders-container">
                      <li className="folder-button-container">{edFolderLink}</li>
                      <li className="folder-button-container">
                        <button type="button" className="folder-button selected-folder">
                          Gmail
                        </button>
                      </li>
                    </ul>
                  </TooltipContent>
                </Tooltip>
              )}
              <div className="MessagesTitle-container">
                <h2 id="MessagesTitle" className="prevent-highlight">
                  Gmail{list.data?.unreadTotal ? ` (${list.data.unreadTotal})` : ''}
                </h2>
              </div>
            </WindowHeader>
            <WindowContent>
              {googleNotice ?? (
                <div id="inbox">
                  <div className="panel-gmail-toolbar">
                    <TextInput
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        setSearch(e.target.value)
                      }
                      value={search}
                      textType="search"
                      enterKeyHint="search"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="Rechercher"
                      className="inbox-search-input"
                    />
                    <div className="panel-gmail-buttons">
                      <Button
                        state={sync.busy ? 'submitting' : ''}
                        disabled={sync.busy}
                        onClick={() =>
                          void sync.run(async () => {
                            await api.post('/api/gmail/sync');
                            await list.reload();
                          })
                        }
                      >
                        Actualiser
                      </Button>
                      {canSend && (
                        <Button onClick={() => setCompose({ to: '', subject: '', body: '' })}>
                          Écrire
                        </Button>
                      )}
                    </div>
                  </div>
                  {sync.error && <p className="panel-form-error">{sync.error}</p>}
                  {list.data?.lastStatus === 'error' && (
                    <p className="panel-form-error">
                      Dernière synchronisation en erreur
                      {list.data.lastError ? ` (${list.data.lastError})` : ''}.
                    </p>
                  )}
                  {list.loading && !list.data ? (
                    <PanelLoading />
                  ) : list.error ? (
                    <PanelError error={list.error} onRetry={() => void list.reload()} />
                  ) : messages.length === 0 ? (
                    <p className="no-message-received">
                      {search
                        ? 'Aucun mail ne correspond à la recherche.'
                        : 'Aucun mail synchronisé pour le moment.'}
                    </p>
                  ) : (
                    <ScrollShadedDiv className="messages-container">
                      <ul>
                        {messages.map((m, index) => (
                          <li
                            key={m.id}
                            style={{ '--order': index } as React.CSSProperties}
                            className={`message-container${selected === m.id ? ' selected' : ''}`}
                            data-read={!m.unread}
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              navigate(`#${encodeURIComponent(m.id)}`, { replace: true })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                navigate(`#${encodeURIComponent(m.id)}`, { replace: true });
                              }
                            }}
                          >
                            <h4 className="message-subject">
                              <span className="author-name">{m.fromName || m.fromAddr}</span>
                            </h4>
                            <p className="message-author">{m.subject || '(sans objet)'}</p>
                            <p className="message-date">{m.date ? fmtDateTime(m.date) : ''}</p>
                          </li>
                        ))}
                      </ul>
                    </ScrollShadedDiv>
                  )}
                </div>
              )}
            </WindowContent>
          </Window>
          <Window growthFactor={3} className="message-content" allowFullscreen={true}>
            <WindowHeader className="message-reader-window-header">
              <h2>Message</h2>
            </WindowHeader>
            <WindowContent>
              <div id="message-reader">
                {selected && !googleNotice ? (
                  <MailReader
                    id={selected}
                    canSend={canSend}
                    onReply={(m) =>
                      setCompose({
                        to: m.fromAddr ?? '',
                        subject: m.subject?.startsWith('Re:')
                          ? m.subject
                          : `Re: ${m.subject ?? ''}`,
                        body: '',
                      })
                    }
                  />
                ) : googleNotice ? (
                  <PanelEmpty>Gmail n’est pas disponible.</PanelEmpty>
                ) : (
                  <p className="no-selected-message-placeholder">
                    Sélectionnez un mail dans la liste pour le lire ici
                  </p>
                )}
              </div>
            </WindowContent>
          </Window>
        </WindowsLayout>
      </WindowsContainer>
      {compose && <ComposePopUp initial={compose} onClose={() => setCompose(null)} />}
    </div>
  );
}

export function gmailErrorMessage(err: unknown): string {
  return errorMessage(err);
}
