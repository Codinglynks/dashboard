/** Fenêtres de la page Gmail : envoi d'un mail (ou réponse) et demande d'autorisation. */
import { useState } from 'react';
import { api } from '../../api';
import { Button, TextInput } from '../../edp/components';
import { PanelModal, PanelNotice, PanelTextArea, useAction } from '../ui';

export interface Draft {
  to: string;
  subject: string;
  body: string;
  /** Message auquel on répond. */
  replyToMessageId?: string;
}

export function ComposePopUp({
  initial,
  onClose,
  onSent,
}: {
  initial: Draft;
  onClose: () => void;
  onSent: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [sent, setSent] = useState(false);
  const action = useAction();
  const set = (k: 'to' | 'subject' | 'body') => (v: string) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <PanelModal className="panel-compose-pop-up" closing={sent} onClose={onClose}>
      <h2>{initial.replyToMessageId ? 'Répondre' : 'Envoyer un mail'}</h2>
      <form
        className="panel-form"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            await api.post('/api/gmail/send', draft);
            setSent(true);
            onSent();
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
            disabled={action.busy || sent}
          >
            Envoyer
          </Button>
        </div>
      </form>
    </PanelModal>
  );
}

export type MailPermission = 'send' | 'modify';

const PERMISSIONS: Record<MailPermission, { title: string; text: string }> = {
  send: {
    title: 'L’envoi de mails n’est pas activé',
    text: 'Autorisez « Gmail (envoi) » dans les paramètres pour envoyer des mails et y répondre.',
  },
  modify: {
    title: 'La modification des mails n’est pas activée',
    text: 'Autorisez « Gmail (modification) » dans les paramètres pour archiver, déplacer, supprimer et marquer vos mails.',
  },
};

export function PermissionPopUp({
  permission,
  onClose,
}: {
  permission: MailPermission;
  onClose: () => void;
}) {
  const { title, text } = PERMISSIONS[permission];
  return (
    <PanelModal onClose={onClose}>
      <PanelNotice title={title} to="../settings/connexions">
        {text}
      </PanelNotice>
    </PanelModal>
  );
}
