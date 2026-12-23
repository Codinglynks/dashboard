/** Fenêtre d'envoi d'un message École Directe (ou d'une réponse), calquée sur celle de Gmail (ComposePopUp). */
import { useState } from 'react';
import { ED_MESSAGE_MAX_LENGTH, ED_MESSAGE_MAX_RECIPIENTS, type EdRecipient } from '@panel/shared';
import { Button, CheckBox, TextInput } from '../../edp/components';
import { edData } from '../../edp/data';
import { useEdp } from '../../edp/EdpProvider';
import { filterRecipients, findSender, recipientKey } from '../../edp/recipients';
import { PanelError, PanelLoading, PanelModal, PanelTextArea, useAction, useLoad } from '../ui';

export interface EdDraft {
  subject: string;
  /** Expéditeur du message auquel on répond. */
  replyTo?: { id?: number; nom?: string; name?: string; role?: string };
}

export function EdComposePopUp({
  initial,
  onClose,
  onSent,
}: {
  initial: EdDraft;
  onClose: () => void;
  onSent: () => void;
}) {
  const { sendMessage } = useEdp();
  const list = useLoad(() => edData.recipients());
  /** `null` : choix de l'utilisateur pas encore modifié (l'expéditeur, pour une réponse). */
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState('');
  const [sent, setSent] = useState(false);
  const action = useAction();

  const sender = initial.replyTo && findSender(list.data ?? [], initial.replyTo);
  const selected = chosen ?? (sender ? [recipientKey(sender)] : []);
  // L'expéditeur en premier : il est visible sans défiler.
  const recipients = sender
    ? [sender, ...(list.data ?? []).filter((r) => r !== sender)]
    : (list.data ?? []);
  const shown = filterRecipients(recipients, search);
  const toggle = (r: EdRecipient) => {
    const key = recipientKey(r);
    setChosen(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
  };

  const send = () =>
    action.run(async () => {
      if (selected.length === 0) throw new Error('Choisissez au moins un destinataire.');
      await sendMessage({
        recipients: recipients
          .filter((r) => selected.includes(recipientKey(r)))
          .map(({ type, id }) => ({ type, id })),
        subject,
        body,
      });
      setSent(true);
      onSent();
    });

  return (
    <PanelModal className="panel-compose-pop-up" closing={sent} onClose={onClose}>
      <h2>{initial.replyTo ? 'Répondre' : 'Envoyer un message'}</h2>
      <form
        className="panel-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <div className="panel-field" role="group" aria-labelledby="panel-recipients-label">
          <span id="panel-recipients-label">
            Destinataires{selected.length > 0 && ` (${selected.length})`}
          </span>
          {list.error ? (
            <PanelError error={list.error} onRetry={() => void list.reload()} />
          ) : !list.data ? (
            <PanelLoading />
          ) : list.data.length === 0 ? (
            <p className="panel-muted">
              Votre établissement ne vous permet d’écrire à personne depuis École Directe.
            </p>
          ) : (
            <>
              {initial.replyTo && !sender && (
                <p className="panel-muted">
                  L’expéditeur ne fait pas partie des personnes à qui vous pouvez écrire.
                </p>
              )}
              <TextInput
                textType="search"
                placeholder="Rechercher"
                aria-label="Rechercher un destinataire"
                enterKeyHint="done"
                autoCorrect="off"
                spellCheck={false}
                value={search}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
                onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                  // Entrée termine la recherche, sans envoyer le message.
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  e.currentTarget.blur();
                }}
              />
              <div className="panel-recipients">
                {shown.map((r) => {
                  const key = recipientKey(r);
                  const checked = selected.includes(key);
                  return (
                    <CheckBox
                      key={key}
                      id={`panel-recipient-${key}`}
                      label={r.detail ? `${r.name} • ${r.detail}` : r.name}
                      checked={checked}
                      disabled={!checked && selected.length >= ED_MESSAGE_MAX_RECIPIENTS}
                      onChange={() => toggle(r)}
                    />
                  );
                })}
                {shown.length === 0 && <p className="panel-muted">Aucun destinataire trouvé.</p>}
              </div>
            </>
          )}
        </div>
        <label className="panel-field">
          <span>Objet</span>
          <TextInput
            textType="text"
            placeholder="Objet"
            enterKeyHint="next"
            value={subject}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSubject(e.target.value)}
            isRequired={true}
            maxLength={200}
          />
        </label>
        <label className="panel-field">
          <span>Message</span>
          <PanelTextArea
            rows={8}
            maxLength={ED_MESSAGE_MAX_LENGTH}
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        {action.error && <p className="panel-form-error">{action.error}</p>}
        <div className="panel-pop-up-buttons">
          <Button onClick={onClose}>Annuler</Button>
          <Button
            buttonType="submit"
            state={action.busy ? 'submitting' : ''}
            disabled={action.busy || sent || !list.data?.length}
          >
            Envoyer
          </Button>
        </div>
      </form>
    </PanelModal>
  );
}
