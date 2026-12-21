/**
 * Administration : onglet « Annonces ». Mêmes fenêtres que l'onglet « Comptes » (formulaire à gauche, liste à
 * droite), composants d'EDP (Window, TextInput, DropDownMenu, Button, PopUp) ; confirmation avant suppression
 * et avant de publier une annonce « Urgent ».
 */
import { useState } from 'react';
import {
  ANNOUNCEMENT_LEVELS,
  ANNOUNCEMENT_MESSAGE_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  type AdminAnnouncementDto,
  type AdminAnnouncementsResponse,
  type AnnouncementLevel,
  type AnnouncementStatus,
} from '@panel/shared';
import { api } from '../../api';
import { useEdp } from '../../edp/EdpProvider';
import {
  Button,
  DropDownMenu,
  TextInput,
  Window,
  WindowHeader,
  WindowsLayout,
} from '../../edp/components';
import { dateInputFromDue, dueFromDateInput, fmtDateTime } from '../../format';
import { useConfirm } from '../ConfirmPopUp';
import {
  PanelDateInput,
  PanelEmpty,
  PanelError,
  PanelLoading,
  PanelModal,
  PanelTextArea,
  PanelWindowBody,
  useAction,
  useLoad,
} from '../ui';
import { LEVEL_LABEL, LevelBadge } from './levels';
import './announcements.css';

const STATUS_LABEL: Record<AnnouncementStatus, string> = {
  active: 'Active',
  expired: 'Expirée',
  inactive: 'Désactivée',
};

/** Premier choix du filtre : le DropDownMenu d'EDP affiche des points quand `options[0]` est vide. */
const ALL = 'all';

/**
 * Valeurs des options d'un DropDownMenu : EDP s'en sert comme `id` des boutons radio. Le filtre, le formulaire
 * de création et la fenêtre de modification ont les mêmes niveaux : on préfixe par le nom du menu pour que
 * chaque `id` reste unique dans la page.
 */
const levelOptions = (menu: string) => ANNOUNCEMENT_LEVELS.map((l) => `${menu}-${l}`);
const levelFromOption = (menu: string, option: string) =>
  ANNOUNCEMENT_LEVELS.find((l) => option === `${menu}-${l}`);

const URGENT_CONFIRM =
  'Publier cette annonce urgente ? Elle s’affichera tout de suite à tous les utilisateurs, qui devront la fermer avec « J’ai compris », et restera en bandeau en haut de l’application tant qu’elle est active.';

interface Draft {
  title: string;
  message: string;
  level: AnnouncementLevel;
  /** Date d'expiration (AAAA-MM-JJ) ; vide = sans expiration. */
  expires: string;
}

const EMPTY: Draft = { title: '', message: '', level: 'info', expires: '' };

/** Champs d'une annonce, communs à la création et à la modification. */
function AnnouncementFields({
  name,
  draft,
  onChange,
}: {
  name: string;
  draft: Draft;
  onChange: (draft: Draft) => void;
}) {
  return (
    <>
      <label className="panel-field">
        <span>Titre</span>
        <TextInput
          textType="text"
          placeholder="Ex. : maintenance ce soir"
          enterKeyHint="next"
          autoCapitalize="sentences"
          value={draft.title}
          isRequired={true}
          warningMessage="Titre requis"
          maxLength={ANNOUNCEMENT_TITLE_MAX}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onChange({ ...draft, title: e.target.value })
          }
        />
      </label>
      <label className="panel-field">
        <span>Message</span>
        <PanelTextArea
          rows={4}
          required
          maxLength={ANNOUNCEMENT_MESSAGE_MAX}
          value={draft.message}
          onChange={(e) => onChange({ ...draft, message: e.target.value })}
        />
      </label>
      <div className="panel-field-row panel-announcement-fields-row">
        <div className="panel-field">
          <span>Niveau</span>
          <DropDownMenu
            name={`${name}-level`}
            options={levelOptions(name)}
            displayedOptions={ANNOUNCEMENT_LEVELS.map((l) => LEVEL_LABEL[l])}
            selected={`${name}-${draft.level}`}
            onChange={(v: string) =>
              onChange({ ...draft, level: levelFromOption(name, v) ?? draft.level })
            }
          />
        </div>
        <label className="panel-field">
          <span>Expiration (facultatif)</span>
          <PanelDateInput
            value={draft.expires}
            onChange={(e) => onChange({ ...draft, expires: e.target.value })}
          />
        </label>
      </div>
    </>
  );
}

function AnnouncementEditor({
  announcement,
  onClose,
  onSaved,
}: {
  announcement: AdminAnnouncementDto;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { timezone } = useEdp();
  const [draft, setDraft] = useState<Draft>({
    title: announcement.title,
    message: announcement.message,
    level: announcement.level,
    expires: dateInputFromDue(announcement.expiresAt, timezone),
  });
  const action = useAction();
  const { confirm, confirmPopUp } = useConfirm();
  // Devient une annonce « Urgent » visible : même confirmation qu'à la création.
  const becomesUrgent =
    draft.level === 'urgent' &&
    announcement.active &&
    !(announcement.level === 'urgent' && announcement.status === 'active');

  const save = async () => {
    if (becomesUrgent && !(await confirm(URGENT_CONFIRM, { confirmLabel: 'Publier' }))) return;
    const res = await action.run(async () => {
      await api.patch(`/api/admin/announcements/${announcement.id}`, {
        title: draft.title.trim(),
        message: draft.message.trim(),
        level: draft.level,
        expiresAt: dueFromDateInput(draft.expires, timezone),
      });
      await onSaved();
      return true;
    });
    if (res) onClose();
  };

  return (
    <>
      <PanelModal className="panel-announcement-editor" wide onClose={onClose}>
        <h2>Modifier l’annonce</h2>
        <form
          className="panel-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <AnnouncementFields name="edit-announcement" draft={draft} onChange={setDraft} />
          {action.error && <p className="panel-form-error">{action.error}</p>}
          <div className="panel-pop-up-buttons">
            <Button onClick={onClose}>Annuler</Button>
            <Button
              buttonType="submit"
              state={action.busy ? 'submitting' : ''}
              disabled={action.busy}
            >
              Enregistrer
            </Button>
          </div>
        </form>
      </PanelModal>
      {confirmPopUp}
    </>
  );
}

export function AnnouncementsTab() {
  const { timezone } = useEdp();
  const [level, setLevel] = useState<AnnouncementLevel | ''>('');
  const list = useLoad(
    () =>
      api.get<AdminAnnouncementsResponse>(
        `/api/admin/announcements${level ? `?level=${level}` : ''}`,
      ),
    [level],
  );
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editing, setEditing] = useState<AdminAnnouncementDto | null>(null);
  const create = useAction();
  const action = useAction();
  const { confirm, confirmPopUp } = useConfirm();
  const act = (fn: () => Promise<unknown>) =>
    action.run(async () => {
      await fn();
      await list.reload();
    });

  const publish = async () => {
    if (draft.level === 'urgent' && !(await confirm(URGENT_CONFIRM, { confirmLabel: 'Publier' })))
      return;
    await create.run(async () => {
      await api.post('/api/admin/announcements', {
        title: draft.title.trim(),
        message: draft.message.trim(),
        level: draft.level,
        expiresAt: dueFromDateInput(draft.expires, timezone),
      });
      setDraft(EMPTY);
      await list.reload();
    });
  };

  const userCount = list.data?.userCount ?? 0;
  const announcements = list.data?.announcements ?? [];

  return (
    <WindowsLayout direction="row" ultimateContainer={true}>
      <Window className="panel-window" growthFactor={1.5}>
        <WindowHeader>
          <h2>Nouvelle annonce</h2>
        </WindowHeader>
        <PanelWindowBody>
          <p className="panel-muted">
            L’annonce s’affiche à tous les utilisateurs à leur prochaine ouverture de l’application,
            jusqu’à ce qu’ils la ferment.
          </p>
          <form
            className="panel-form"
            onSubmit={(e) => {
              e.preventDefault();
              void publish();
            }}
          >
            <AnnouncementFields name="new-announcement" draft={draft} onChange={setDraft} />
            {create.error && <p className="panel-form-error">{create.error}</p>}
            <Button
              buttonType="submit"
              state={create.busy ? 'submitting' : ''}
              disabled={create.busy || !draft.title.trim() || !draft.message.trim()}
            >
              Publier
            </Button>
          </form>
        </PanelWindowBody>
      </Window>
      <Window className="panel-window" growthFactor={2}>
        <WindowHeader>
          <h2>Annonces</h2>
        </WindowHeader>
        <PanelWindowBody>
          <div className="panel-log-filters">
            <DropDownMenu
              name="announcement-level-filter"
              options={[ALL, ...levelOptions('filter')]}
              displayedOptions={['Tous niveaux', ...ANNOUNCEMENT_LEVELS.map((l) => LEVEL_LABEL[l])]}
              selected={level ? `filter-${level}` : ALL}
              onChange={(v: string) => setLevel(levelFromOption('filter', v) ?? '')}
            />
          </div>
          {action.error && <p className="panel-form-error">{action.error}</p>}
          {list.loading && !list.data ? (
            <PanelLoading />
          ) : list.error ? (
            <PanelError error={list.error} onRetry={() => void list.reload()} />
          ) : announcements.length === 0 ? (
            <PanelEmpty>Aucune annonce.</PanelEmpty>
          ) : (
            <ul className="panel-task-list">
              {announcements.map((a) => (
                <li
                  key={a.id}
                  className={`panel-task detailed-task${a.status === 'active' ? '' : ' done'}`}
                >
                  <div className="task-header">
                    <h4 className="panel-task-name">{a.title}</h4>
                    <div className="panel-admin-badges">
                      <LevelBadge level={a.level} />
                      <span className={`panel-status${a.status === 'active' ? ' ok' : ''}`}>
                        {STATUS_LABEL[a.status]}
                      </span>
                    </div>
                  </div>
                  <p className="panel-announcement-preview">{a.message}</p>
                  <div className="panel-admin-dates">
                    <span className="add-date">
                      Publiée le {fmtDateTime(a.createdAt, timezone)}
                      {a.createdByName ? ` par ${a.createdByName}` : ''}
                    </span>
                    <span className="add-date">
                      {a.expiresAt
                        ? `${a.status === 'expired' ? 'Expirée' : 'Expire'} le ${fmtDateTime(a.expiresAt, timezone)}`
                        : 'Sans date d’expiration'}
                    </span>
                    <span className="add-date">
                      {a.readCount === 0
                        ? 'Lue par aucun utilisateur'
                        : `Lue par ${a.readCount} utilisateur${a.readCount > 1 ? 's' : ''} sur ${userCount}`}
                    </span>
                  </div>
                  <div className="panel-admin-actions">
                    <Button onClick={() => setEditing(a)}>Modifier</Button>
                    {a.active ? (
                      <Button
                        onClick={() =>
                          void act(() =>
                            api.patch(`/api/admin/announcements/${a.id}`, { active: false }),
                          )
                        }
                      >
                        Désactiver
                      </Button>
                    ) : (
                      <Button
                        onClick={async () =>
                          (a.level !== 'urgent' ||
                            (await confirm(URGENT_CONFIRM, { confirmLabel: 'Publier' }))) &&
                          void act(() =>
                            api.patch(`/api/admin/announcements/${a.id}`, { active: true }),
                          )
                        }
                      >
                        Réactiver
                      </Button>
                    )}
                    <Button
                      className="panel-danger-button"
                      onClick={async () =>
                        (await confirm(
                          `Supprimer définitivement l’annonce « ${a.title} » ? Le nombre de lectures sera perdu. Cette action est irréversible.`,
                          { confirmLabel: 'Supprimer', danger: true },
                        )) && void act(() => api.del(`/api/admin/announcements/${a.id}`))
                      }
                    >
                      Supprimer
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </PanelWindowBody>
      </Window>
      {editing && (
        <AnnouncementEditor
          announcement={editing}
          onClose={() => setEditing(null)}
          onSaved={list.reload}
        />
      )}
      {confirmPopUp}
    </WindowsLayout>
  );
}
