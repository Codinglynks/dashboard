/**
 * Messagerie (`/messaging`) et Gmail (`/gmail`) : messagerie École Directe d'EDP (dossiers, lecture,
 * archivage, déplacement, pièces jointes) et, dans la même interface, un dossier « Gmail ».
 */
import { useEffect, useState, type ComponentType } from 'react';
import { Link } from 'react-router-dom';
import {
  MessagingIcon,
  SendIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../../edp/components';
import { replySubject } from '../../edp/gmail-adapter';
import { useEdp } from '../../edp/EdpProvider';
import VMessaging from '../../vendor/edp/components/app/Messaging/Messaging';
import { useIntegrations } from '../AppShell';
import { EdComposePopUp, type EdDraft } from '../mail/EdComposePopUp';
import { GmailView } from '../mail/GmailView';
import { useNotify } from '../mail/useNotify';
import { MailIcon } from '../icons';
import { EdNotLinked } from './EdNotLinked';
import { PanelNotice } from '../ui';
import { RefreshRegistrar } from '../mobile/refresh';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Messaging = VMessaging as ComponentType<any>;

/** Message de `sortedMessages` (champs lus ici). */
interface EdMessage {
  folderId: number;
  subject: string | null;
  from: EdDraft['replyTo'];
}

export function MessagingPage({ source }: { source: 'ecoledirecte' | 'gmail' }) {
  const edp = useEdp();
  const { ed, google, school, schoolName } = useIntegrations();
  const notify = useNotify();
  const [draft, setDraft] = useState<EdDraft | null>(null);
  const edLinked = Boolean(ed?.linked);
  const gmailAvailable = Boolean(google?.enabled && google.gmailEnabled);
  // Messagerie Pronote : lecture seule (ni classeurs, ni archivage, ni suppression). Classe posée sur
  // la racine, car les listes de dossiers d'EDP s'affichent dans un portail hors de la page.
  const readOnly = source === 'ecoledirecte' && school === 'pronote';

  useEffect(() => {
    document.documentElement.classList.toggle('messaging-read-only', readOnly);
    return () => document.documentElement.classList.remove('messaging-read-only');
  }, [readOnly]);

  // Sans École Directe ni Google : rien à afficher, message clair.
  if (!edLinked && !gmailAvailable) return <EdNotLinked page="messaging" title="Messagerie" />;

  const googleNotice = !google?.enabled ? (
    <PanelNotice title="Google n’est pas configuré">
      L’intégration Google (Gmail) n’est pas activée sur cette instance.
    </PanelNotice>
  ) : !google.gmailEnabled ? (
    <PanelNotice title="Gmail n’est pas disponible">
      Gmail est désactivé sur cette instance.
    </PanelNotice>
  ) : !google.linked || !google.features.gmail ? (
    <PanelNotice
      title="Gmail n’est pas connecté"
      to="../settings/connexions"
      linkLabel="Connecter Gmail"
    >
      Autorisez l’accès à Gmail dans les paramètres pour afficher vos mails ici.
    </PanelNotice>
  ) : google.needsReauth ? (
    <PanelNotice
      title="Connexion Google expirée"
      to="../settings/connexions"
      linkLabel="Reconnecter Google"
    >
      La connexion à Google a expiré : reconnectez-la dans les paramètres.
    </PanelNotice>
  ) : null;

  const gmailView = (
    <GmailView
      canSend={Boolean(google?.features.gmail_send)}
      canModify={Boolean(google?.features.gmail_modify)}
      googleNotice={googleNotice}
      edFolderLink={
        edLinked ? (
          <Link to="../messaging" className="folder-button">
            <MessagingIcon className="folder-icon-tooltip" />
            Boîte de réception {schoolName}
          </Link>
        ) : null
      }
    />
  );

  return (
    <>
      {source === 'ecoledirecte' && <RefreshRegistrar fn={() => edp.refreshApp()} />}
      <Messaging
        isLoggedIn={edp.isLoggedIn}
        activeAccount={edp.activeAccount}
        fetchMessages={edp.fetchMessages}
        fetchMessageContent={edp.fetchMessageContent}
        fetchMessageMarkAsUnread={edp.fetchMessageMarkAsUnread}
        renameFolder={edp.renameFolder}
        deleteFolder={edp.deleteFolder}
        createFolder={edp.createFolder}
        archiveMessage={edp.archiveMessage}
        unarchiveMessage={edp.unarchiveMessage}
        moveMessage={edp.moveMessage}
        deleteMessage={edp.deleteMessage}
        edEnabled={edLinked}
        source={source}
        gmailView={gmailView}
        inboxHeaderActions={
          readOnly ? null : (
            <Tooltip
              className="edit-folder-tooltip panel-mail-send"
              placement="bottom"
              onClick={(e: React.MouseEvent) => e.stopPropagation()}
            >
              <TooltipTrigger>
                <button
                  type="button"
                  className="panel-mail-header-button"
                  aria-label="Envoyer un message"
                  onClick={() => setDraft({ subject: '' })}
                >
                  <SendIcon className="edit-folder-icon" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Envoyer un message</TooltipContent>
            </Tooltip>
          )
        }
        renderMessageActions={(message: EdMessage) =>
          // Ni « Envoyés », ni « Brouillons » : l'expéditeur est l'utilisateur.
          readOnly || message.folderId === -1 || message.folderId === -4 ? null : (
            <Tooltip className="action-button-main">
              <TooltipTrigger>
                <button
                  type="button"
                  className="action-button"
                  aria-label="Répondre"
                  onClick={() =>
                    setDraft({ subject: replySubject(message.subject), replyTo: message.from })
                  }
                >
                  <SendIcon />
                </button>
              </TooltipTrigger>
              <TooltipContent>Répondre</TooltipContent>
            </Tooltip>
          )
        }
        gmailFolderLink={
          gmailAvailable ? (
            <Link to="../gmail" className="folder-button">
              <MailIcon className="folder-icon-tooltip" />
              Gmail
            </Link>
          ) : null
        }
      />
      {draft && (
        <EdComposePopUp
          initial={draft}
          onClose={() => setDraft(null)}
          onSent={() => notify('Message envoyé.')}
        />
      )}
    </>
  );
}
