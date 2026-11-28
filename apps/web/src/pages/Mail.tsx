import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { GoogleStatus, MailDetail, MailListResponse } from '@panel/shared';
import { api } from '../api';
import { fmtDateTime } from '../format';
import { Alert, Button, Card, Empty, ErrorBox, Field, Spinner, useAction, useLoad } from '../ui';

function Compose({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState({ to: '', subject: '', body: '' });
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  if (sent)
    return (
      <Alert
        tone="ok"
        action={
          <Button small onClick={onClose}>
            Fermer
          </Button>
        }
      >
        Mail envoyé.
      </Alert>
    );
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await api.post('/api/gmail/send', form);
          setSent(true);
        });
      }}
    >
      <Field label="À">
        <input
          type="email"
          value={form.to}
          onChange={(e) => setForm({ ...form, to: e.target.value })}
          required
        />
      </Field>
      <Field label="Objet">
        <input
          value={form.subject}
          onChange={(e) => setForm({ ...form, subject: e.target.value })}
          required
          maxLength={200}
        />
      </Field>
      <Field label="Message">
        <textarea
          value={form.body}
          onChange={(e) => setForm({ ...form, body: e.target.value })}
          required
          rows={6}
        />
      </Field>
      <ErrorBox error={error} />
      <div className="btn-row">
        <Button variant="primary" type="submit" busy={busy}>
          Envoyer
        </Button>
        <Button type="button" onClick={onClose}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

export function Mail() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const status = useLoad(() => api.get<GoogleStatus>('/api/google/status'));
  const list = useLoad(
    () => api.get<MailListResponse>(`/api/gmail/messages?limit=30${unreadOnly ? '&unread=1' : ''}`),
    [unreadOnly],
  );
  const [open, setOpen] = useState<MailDetail | null>(null);
  const [composing, setComposing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const action = useAction();

  const notConnected =
    list.error?.code === 'google_not_connected' || list.error?.code === 'google_reauth_required';

  const openMail = (id: string) =>
    action.run(async () => {
      setOpen(await api.get<MailDetail>(`/api/gmail/messages/${id}`));
    });

  const toTask = (id: string) =>
    action.run(async () => {
      const r = await api.post<{ created: boolean }>(`/api/gmail/messages/${id}/task`);
      setNotice(r.created ? 'Tâche créée.' : 'Une tâche existe déjà pour ce mail.');
    });

  const refresh = () =>
    action.run(async () => {
      list.setData(
        await api.get<MailListResponse>(
          `/api/gmail/messages?limit=30&refresh=1${unreadOnly ? '&unread=1' : ''}`,
        ),
      );
    });

  return (
    <div className="page">
      <div className="page-head">
        <h1>Mails</h1>
        {!notConnected && (
          <div className="btn-row">
            <Button onClick={() => setUnreadOnly(!unreadOnly)}>
              {unreadOnly ? 'Tous' : 'Non lus'}
            </Button>
            <Button onClick={() => void refresh()} busy={action.busy}>
              Actualiser
            </Button>
            {status.data?.features.gmail_send && (
              <Button variant="primary" onClick={() => setComposing(true)}>
                Écrire
              </Button>
            )}
          </div>
        )}
      </div>

      {notConnected && (
        <Alert tone="warn" action={<Link to="/settings">Réglages</Link>}>
          Gmail n'est pas connecté (ou la connexion a expiré). Activez-le dans les réglages.
        </Alert>
      )}
      {notice && (
        <Alert
          tone="ok"
          action={
            <Button small variant="ghost" onClick={() => setNotice(null)}>
              OK
            </Button>
          }
        >
          {notice}
        </Alert>
      )}
      <ErrorBox error={action.error} />
      {!notConnected && <ErrorBox error={list.error} onRetry={() => void list.reload()} />}

      {composing && (
        <Card title="Nouveau message">
          <Compose onClose={() => setComposing(false)} />
        </Card>
      )}

      {list.loading && !list.data && !notConnected && <Spinner />}
      <div className={`mail-layout ${open ? 'has-detail' : ''}`}>
        {list.data && (
          <Card
            className="mail-list-card"
            title={`Boîte de réception${list.data.unreadTotal !== null ? ` · ${list.data.unreadTotal} non lu(s)` : ''}`}
          >
            {list.data.messages.length === 0 && <Empty>Aucun mail.</Empty>}
            <ul className="list mail-list">
              {list.data.messages.map((m) => (
                <li
                  key={m.id}
                  className={`item mail-row ${m.unread ? 'unread' : ''} ${open?.id === m.id ? 'active' : ''}`}
                >
                  <button
                    type="button"
                    className="mail-row-open"
                    onClick={() => void openMail(m.id)}
                    aria-label={`Ouvrir : ${m.subject || '(sans objet)'}`}
                  >
                    <span className={`mail-dot ${m.unread ? 'on' : ''}`} aria-hidden="true" />
                    <span className="main">
                      <span className="title">{m.subject || '(sans objet)'}</span>
                      <span className="meta">
                        <span>{m.fromName ?? m.fromAddr}</span>
                        {m.date && <span>{fmtDateTime(m.date)}</span>}
                      </span>
                    </span>
                  </button>
                  <Button
                    small
                    variant="ghost"
                    onClick={() => void toTask(m.id)}
                    aria-label="Créer une tâche"
                  >
                    ＋ Tâche
                  </Button>
                </li>
              ))}
            </ul>
            {list.data.lastSyncAt && (
              <p className="empty">
                Métadonnées synchronisées le {fmtDateTime(list.data.lastSyncAt)}. Le contenu des
                mails n'est jamais enregistré.
              </p>
            )}
          </Card>
        )}

        {open && (
          <Card
            className="mail-detail"
            title={open.subject || '(sans objet)'}
            action={
              <Button small variant="ghost" onClick={() => setOpen(null)}>
                Fermer
              </Button>
            }
          >
            <div className="meta">
              De {open.fromName ? `${open.fromName} <${open.fromAddr}>` : open.fromAddr}
              {open.date && ` · ${fmtDateTime(open.date)}`}
            </div>
            {open.hasHtmlOnly && (
              <Alert tone="info">Ce mail est au format HTML : affiché en texte brut.</Alert>
            )}
            <div className="mail-body">{open.text || '(message vide)'}</div>
            <div className="btn-row">
              <Button variant="primary" onClick={() => void toTask(open.id)} busy={action.busy}>
                Créer une tâche
              </Button>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
