/**
 * Administration (admins uniquement), refaite avec les composants génériques d'EDP (Window, Tabs, Button,
 * DropDownMenu, PopUp, Tooltip) :
 *  - Comptes : invitations (création, liste, révocation), comptes (rôle, désactivation, lien de
 *    réinitialisation du mot de passe, méthodes de connexion détachables) ;
 *  - Annonces diffusées à tous les utilisateurs (panel/announcements/AdminAnnouncements.tsx) ;
 *  - Journaux techniques (filtres, pagination), journal d'audit, état des synchronisations.
 * Un code TOTP déverrouille l'ensemble pour 15 minutes ; sans lui, seules les invitations sont accessibles.
 */
import { useState } from 'react';
import {
  androidVersionSchema,
  PRIVACY_POLICY_VERSION,
  type AdminAndroidMinimum,
  type AdminInvitation,
  type AdminUser,
  type AuditEntryDto,
  type LinkResponse,
  type LogEntryDto,
  type OnboardingStatus,
  type Role,
  type SyncStatusDto,
} from '@panel/shared';
import { api } from '../../api';
import {
  Button,
  DropDownMenu,
  PadlockIcon,
  Tabs,
  TextInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TrashIcon,
  Window,
  WindowHeader,
  WindowsContainer,
  WindowsLayout,
} from '../../edp/components';
import { fmtDateTime } from '../../format';
import { AnnouncementsTab } from '../announcements/AdminAnnouncements';
import { useIntegrations } from '../AppShell';
import { useAdminUnlock } from '../auth/useAdminUnlock';
import { useConfirm } from '../ConfirmPopUp';
import { PrivacyLink } from '../PrivacyLink';
import {
  PanelEmpty,
  PanelError,
  PanelLoading,
  PanelModal,
  PanelNotice,
  PanelToolbar,
  PanelWindowBody,
  useAction,
  useLoad,
} from '../ui';

const PROVIDER: Record<string, string> = {
  password: 'Mot de passe',
  google: 'Google',
  ecoledirecte: 'École Directe',
};
const ROLE_LABEL: Record<Role, string> = { user: 'Utilisateur', admin: 'Administrateur' };
const ROLES: Role[] = ['user', 'admin'];
/**
 * Valeurs des options d'un DropDownMenu : EDP s'en sert comme `id`. « admin » est déjà celui de la page, et chaque
 * compte a son menu : on préfixe par le nom du menu (comme les niveaux d'annonce).
 */
const roleOption = (menu: string, role: Role) => `${menu}-${role}`;
const roleFromOption = (menu: string, option: string) =>
  ROLES.find((r) => option === roleOption(menu, r)) ?? 'user';

/** Choix du rôle (invitation, compte). */
function RoleMenu({
  name,
  role,
  onChange,
}: {
  name: string;
  role: Role;
  onChange: (role: Role) => void;
}) {
  return (
    <DropDownMenu
      name={name}
      options={ROLES.map((r) => roleOption(name, r))}
      displayedOptions={ROLES.map((r) => ROLE_LABEL[r])}
      selected={roleOption(name, role)}
      onChange={(v: string) => onChange(roleFromOption(name, v))}
    />
  );
}
const ONBOARDING_LABEL: Record<OnboardingStatus, string> = {
  idle: 'Présentation jamais proposée',
  pending: 'Présentation en cours',
  completed: 'Présentation terminée',
  dismissed: 'Présentation quittée',
};
const TABS = ['users', 'announcements', 'logs', 'audit', 'sync'] as const;
type Tab = (typeof TABS)[number];

/** Lien à usage unique (invitation, réinitialisation) : affiché une seule fois, dans une PopUp d'EDP. */
function LinkPopUp({
  title,
  link,
  onClose,
}: {
  title: string;
  link: LinkResponse;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <PanelModal className="panel-link-pop-up" onClose={onClose}>
      <h2>{title}</h2>
      <p className="panel-muted">
        Lien à usage unique, valable jusqu’au {fmtDateTime(link.expiresAt)}. Il ne sera plus affiché
        : copiez-le maintenant.
      </p>
      <code className="panel-secret">{link.url}</code>
      <div className="panel-pop-up-buttons">
        <Button
          onClick={() => void navigator.clipboard?.writeText(link.url).then(() => setCopied(true))}
        >
          {copied ? 'Copié' : 'Copier le lien'}
        </Button>
        <Button onClick={onClose}>Fermer</Button>
      </div>
    </PanelModal>
  );
}

/** Remplace les fenêtres protégées tant que le code n'est pas validé. */
function LockedWindow({ trusted, onUnlock }: { trusted: boolean; onUnlock: () => void }) {
  return (
    <Window className="panel-window" growthFactor={2}>
      <WindowHeader>
        <h2>Accès protégé</h2>
      </WindowHeader>
      <PanelWindowBody>
        <PanelNotice
          title={trusted ? 'Validez avec cet appareil' : 'Validez votre code'}
          icon={<PadlockIcon className="panel-lock-icon" />}
          action={<Button onClick={onUnlock}>{trusted ? 'Ouvrir' : 'Saisir le code'}</Button>}
        >
          {trusted
            ? 'L’empreinte ou le code de votre téléphone ouvre toute l’administration, jusqu’à ce que vous quittiez cette page.'
            : 'Le code de votre application d’authentification ouvre toute l’administration pendant 15 minutes.'}
        </PanelNotice>
      </PanelWindowBody>
    </Window>
  );
}

function UsersTab({
  unlocked,
  trusted,
  requestUnlock,
}: {
  unlocked: boolean;
  trusted: boolean;
  requestUnlock: () => Promise<boolean>;
}) {
  const { user: me } = useIntegrations();
  const users = useLoad(
    () =>
      unlocked ? api.get<{ users: AdminUser[] }>('/api/admin/users') : Promise.resolve(undefined),
    [unlocked],
  );
  const invitations = useLoad(() =>
    api.get<{ invitations: AdminInvitation[] }>('/api/admin/invitations'),
  );
  const [note, setNote] = useState('');
  const [role, setRole] = useState<Role>('user');
  const [link, setLink] = useState<{ title: string; link: LinkResponse } | null>(null);
  const action = useAction();
  const { confirm, confirmPopUp } = useConfirm();
  const act = (fn: () => Promise<unknown>) =>
    action.run(async () => {
      await fn();
      await Promise.all([users.reload(), invitations.reload()]);
    });

  // EDP fixe l'ordre des fenêtres au montage du conteneur et retient leur disposition par nom : un conteneur par état.
  const container = unlocked ? 'admin-users' : 'admin-users-locked';
  return (
    <>
      <WindowsContainer key={container} name={container}>
        <WindowsLayout direction="row" ultimateContainer={true}>
          <WindowsLayout direction="column">
            <Window className="panel-window" growthFactor={1.5}>
              <WindowHeader>
                <h2>Inviter quelqu’un</h2>
              </WindowHeader>
              <PanelWindowBody>
                <form
                  className="panel-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void action.run(async () => {
                      // Inviter un administrateur demande le code, contrairement aux autres invitations.
                      if (role === 'admin' && !unlocked && !(await requestUnlock())) return;
                      const res = await api.post<LinkResponse>('/api/admin/invitations', {
                        role,
                        note: note.trim() || undefined,
                        ttlHours: 72,
                      });
                      setNote('');
                      setLink({ title: 'Lien d’invitation', link: res });
                      await invitations.reload();
                    });
                  }}
                >
                  <label className="panel-field">
                    <span>Note (facultatif, ex. le prénom)</span>
                    <TextInput
                      textType="text"
                      value={note}
                      enterKeyHint="done"
                      maxLength={120}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNote(e.target.value)}
                    />
                  </label>
                  <div className="panel-field">
                    <span>Rôle</span>
                    <RoleMenu name="invite-role" role={role} onChange={setRole} />
                  </div>
                  {!unlocked && action.error && <p className="panel-form-error">{action.error}</p>}
                  <Button buttonType="submit" state={action.busy ? 'submitting' : ''}>
                    Créer le lien (72 h)
                  </Button>
                </form>
              </PanelWindowBody>
            </Window>
            <Window className="panel-window">
              <WindowHeader>
                <h2>Invitations en attente</h2>
              </WindowHeader>
              <PanelWindowBody>
                {invitations.loading && !invitations.data ? (
                  <PanelLoading />
                ) : invitations.error ? (
                  <PanelError error={invitations.error} onRetry={() => void invitations.reload()} />
                ) : (invitations.data?.invitations ?? []).length === 0 ? (
                  <PanelEmpty>Aucune invitation en attente.</PanelEmpty>
                ) : (
                  <ul className="panel-task-list">
                    {invitations.data!.invitations.map((i) => (
                      <li key={i.id} className="panel-task panel-card-row">
                        <div className="panel-card-row-text">
                          <h4>
                            {i.kind === 'reset'
                              ? `Réinitialisation — ${i.targetUserName ?? 'compte'}`
                              : `Invitation ${ROLE_LABEL[i.role].toLowerCase()}${i.note ? ` — ${i.note}` : ''}`}
                          </h4>
                          <span className="add-date">Expire le {fmtDateTime(i.expiresAt)}</span>
                        </div>
                        <Button
                          onClick={() => void act(() => api.del(`/api/admin/invitations/${i.id}`))}
                        >
                          Révoquer
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </PanelWindowBody>
            </Window>
            {unlocked && (
              <Window className="panel-window">
                <WindowHeader>
                  <h2>Politique de confidentialité</h2>
                </WindowHeader>
                <PanelWindowBody>
                  <p className="panel-muted">
                    Tous les comptes, y compris le vôtre, devront accepter de nouveau la politique
                    de confidentialité, dès leur prochaine action.
                  </p>
                  <p className="panel-muted">
                    <PrivacyLink>Lire la politique de confidentialité</PrivacyLink>
                  </p>
                  <Button
                    state={action.busy ? 'submitting' : ''}
                    onClick={async () =>
                      (await confirm(
                        'Réafficher la politique de confidentialité à tous les comptes ? Chacun devra l’accepter de nouveau.',
                        { confirmLabel: 'Réafficher' },
                      )) && void act(() => api.post('/api/admin/privacy/reset'))
                    }
                  >
                    Réafficher à tous
                  </Button>
                </PanelWindowBody>
              </Window>
            )}
          </WindowsLayout>
          {unlocked ? (
            <Window className="panel-window" growthFactor={2}>
              <WindowHeader>
                <h2>Comptes</h2>
              </WindowHeader>
              <PanelWindowBody>
                {action.error && <p className="panel-form-error">{action.error}</p>}
                {!users.data && (users.loading || !users.error) ? (
                  <PanelLoading />
                ) : users.error ? (
                  <PanelError error={users.error} onRetry={() => void users.reload()} />
                ) : (
                  <ul className="panel-task-list">
                    {users.data!.users.map((u) => (
                      <li
                        key={u.id}
                        className={`panel-task detailed-task${u.active ? '' : ' done'}`}
                      >
                        <div className="task-header">
                          <h4 className="panel-task-name">{u.displayName}</h4>
                          <div className="panel-admin-badges">
                            <span className="panel-status">{ROLE_LABEL[u.role]}</span>
                            {!u.active && <span className="panel-status ko">Désactivé</span>}
                            <span
                              className={`panel-status${u.onboardingStatus === 'completed' ? ' ok' : ''}`}
                            >
                              {ONBOARDING_LABEL[u.onboardingStatus]}
                            </span>
                            {u.privacyVersion !== PRIVACY_POLICY_VERSION && (
                              <span className="panel-status ko">Confidentialité à accepter</span>
                            )}
                            {u.id === me.id && <span className="panel-status ok">Vous</span>}
                          </div>
                        </div>
                        <div className="panel-admin-dates">
                          <span className="add-date">Créé le {fmtDateTime(u.createdAt)}</span>
                          <span className="add-date">
                            {u.lastSeenAt
                              ? `Dernière activité le ${fmtDateTime(u.lastSeenAt)}`
                              : 'Aucune activité enregistrée'}
                          </span>
                          <span className="add-date">
                            {u.privacyAcceptedAt
                              ? `Politique de confidentialité acceptée le ${fmtDateTime(u.privacyAcceptedAt)} (version ${u.privacyVersion ?? 'inconnue'})`
                              : 'Politique de confidentialité jamais acceptée'}
                          </span>
                        </div>
                        <div className="panel-admin-identities">
                          {u.identities.length === 0 && (
                            <span className="add-date">Aucune méthode de connexion</span>
                          )}
                          {u.identities.map((i) => (
                            <Tooltip key={i.id} placement="top">
                              <TooltipTrigger>
                                <button
                                  type="button"
                                  className="panel-identity-chip"
                                  aria-label={`Délier ${PROVIDER[i.provider]} de ${u.displayName}`}
                                  onClick={async () =>
                                    (await confirm(
                                      `Délier « ${PROVIDER[i.provider]} » de ${u.displayName} ?`,
                                      { confirmLabel: 'Délier', danger: true },
                                    )) &&
                                    void act(() =>
                                      api.del(`/api/admin/users/${u.id}/identities/${i.id}`),
                                    )
                                  }
                                >
                                  {PROVIDER[i.provider]}
                                  {i.label ? ` · ${i.label}` : ''}
                                  <TrashIcon className="panel-identity-chip-icon" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>Délier cette méthode de connexion</TooltipContent>
                            </Tooltip>
                          ))}
                        </div>
                        {u.id !== me.id && (
                          <div className="panel-admin-actions">
                            <RoleMenu
                              name={`role-${u.id}`}
                              role={u.role}
                              onChange={(v) =>
                                void act(() =>
                                  api.patch(`/api/admin/users/${u.id}/role`, { role: v }),
                                )
                              }
                            />
                            <Button
                              onClick={() =>
                                void action.run(async () => {
                                  const res = await api.post<LinkResponse>(
                                    `/api/admin/users/${u.id}/reset-password`,
                                  );
                                  setLink({
                                    title: `Réinitialisation — ${u.displayName}`,
                                    link: res,
                                  });
                                  await invitations.reload();
                                })
                              }
                            >
                              Lien de mot de passe
                            </Button>
                            {u.active && (
                              <Button
                                onClick={async () =>
                                  (await confirm(
                                    `Relancer la présentation pour ${u.displayName} ? Elle s’affichera à sa prochaine visite.`,
                                    { confirmLabel: 'Relancer' },
                                  )) &&
                                  void act(() =>
                                    api.post(`/api/admin/users/${u.id}/onboarding/reset`),
                                  )
                                }
                              >
                                Réinitialiser la présentation
                              </Button>
                            )}
                            {u.active && u.privacyVersion !== null && (
                              <Button
                                onClick={async () =>
                                  (await confirm(
                                    `Réafficher la politique de confidentialité à ${u.displayName} ? Il faudra l’accepter de nouveau pour continuer.`,
                                    { confirmLabel: 'Réafficher' },
                                  )) &&
                                  void act(() => api.post(`/api/admin/users/${u.id}/privacy/reset`))
                                }
                              >
                                Réafficher la confidentialité
                              </Button>
                            )}
                            {u.active ? (
                              <Button
                                className="panel-danger-button"
                                onClick={async () =>
                                  (await confirm(
                                    `Désactiver ${u.displayName} ? Ses sessions seront fermées.`,
                                    { confirmLabel: 'Désactiver', danger: true },
                                  )) &&
                                  void act(() => api.post(`/api/admin/users/${u.id}/deactivate`))
                                }
                              >
                                Désactiver
                              </Button>
                            ) : (
                              <Button
                                onClick={() =>
                                  void act(() => api.post(`/api/admin/users/${u.id}/reactivate`))
                                }
                              >
                                Réactiver
                              </Button>
                            )}
                            <Button
                              className="panel-danger-button"
                              onClick={async () =>
                                (await confirm(
                                  `Supprimer définitivement le compte de ${u.displayName} ? Toutes ses données (tâches, notes, mails, agenda, photo, méthodes de connexion) seront effacées. Cette action est irréversible.`,
                                  { confirmLabel: 'Supprimer définitivement', danger: true },
                                )) && void act(() => api.del(`/api/admin/users/${u.id}`))
                              }
                            >
                              Supprimer définitivement
                            </Button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </PanelWindowBody>
            </Window>
          ) : (
            <LockedWindow trusted={trusted} onUnlock={() => void requestUnlock()} />
          )}
        </WindowsLayout>
      </WindowsContainer>
      {link && <LinkPopUp title={link.title} link={link.link} onClose={() => setLink(null)} />}
      {confirmPopUp}
    </>
  );
}

/** Valeur du premier choix des filtres : le DropDownMenu d'EDP affiche des points quand `options[0]` est vide. */
const ALL = 'all';

const LOG_FILTERS = {
  category: {
    options: [ALL, 'auth', 'sync', 'server', 'admin'],
    labels: ['Toutes catégories', 'Connexions', 'Synchros', 'Erreurs serveur', 'Admin'],
  },
  level: {
    options: [ALL, 'info', 'warn', 'error'],
    labels: ['Tous niveaux', 'info', 'warn', 'error'],
  },
  method: {
    options: [ALL, 'password', 'google', 'ecoledirecte', 'bootstrap', 'invitation'],
    labels: [
      'Toutes méthodes',
      'Mot de passe',
      'Google',
      'École Directe',
      'Amorçage',
      'Invitation',
    ],
  },
} as const;
type LogFilters = { category: string; level: string; method: string; event: string };

function LogsTab() {
  const [filters, setFilters] = useState<LogFilters>({
    category: '',
    level: '',
    method: '',
    event: '',
  });
  const [applied, setApplied] = useState(filters);
  const [extra, setExtra] = useState<LogEntryDto[]>([]);
  const [next, setNext] = useState<number | null | undefined>(undefined);
  const query = (before?: number) => {
    const q = new URLSearchParams({ limit: '50' });
    for (const [k, v] of Object.entries(applied)) if (v) q.set(k, v);
    if (before) q.set('before', String(before));
    return `/api/admin/logs?${q}`;
  };
  const logs = useLoad(
    () => api.get<{ logs: LogEntryDto[]; nextBefore: number | null }>(query()),
    [applied],
  );
  const more = useAction();
  const rows = [...(logs.data?.logs ?? []), ...extra];
  const cursor = next === undefined ? (logs.data?.nextBefore ?? null) : next;

  return (
    <Window className="panel-window">
      <WindowHeader>
        <h2>Journaux techniques</h2>
      </WindowHeader>
      <PanelWindowBody>
        <form
          className="panel-log-filters"
          onSubmit={(e) => {
            e.preventDefault();
            setExtra([]);
            setNext(undefined);
            setApplied(filters);
          }}
        >
          {(Object.keys(LOG_FILTERS) as (keyof typeof LOG_FILTERS)[]).map((k) => (
            <DropDownMenu
              key={k}
              name={`log-${k}`}
              options={[...LOG_FILTERS[k].options]}
              displayedOptions={[...LOG_FILTERS[k].labels]}
              selected={filters[k] || ALL}
              onChange={(v: string) => setFilters({ ...filters, [k]: v === ALL ? '' : v })}
            />
          ))}
          <TextInput
            textType="text"
            placeholder="Événement (ex. login_failed)"
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={filters.event}
            maxLength={64}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setFilters({ ...filters, event: e.target.value })
            }
          />
          <Button buttonType="submit">Filtrer</Button>
        </form>
        {logs.loading && !logs.data ? (
          <PanelLoading />
        ) : logs.error ? (
          <PanelError error={logs.error} onRetry={() => void logs.reload()} />
        ) : rows.length === 0 ? (
          <PanelEmpty>Aucune entrée.</PanelEmpty>
        ) : (
          <div className="panel-table-wrapper">
            <table className="panel-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Niveau</th>
                  <th>Catégorie</th>
                  <th>Événement</th>
                  <th>Utilisateur</th>
                  <th>Méthode</th>
                  <th>Détail</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id} className={`level-${l.level}`}>
                    <td>{fmtDateTime(l.createdAt)}</td>
                    <td>
                      <span className={`panel-status${l.level === 'error' ? ' ko' : ''}`}>
                        {l.level}
                      </span>
                    </td>
                    <td>{l.category}</td>
                    <td>{l.event}</td>
                    <td>{l.userName ?? '—'}</td>
                    <td>{l.method ?? '—'}</td>
                    <td className="panel-mono">{l.detail ? JSON.stringify(l.detail) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {more.error && <p className="panel-form-error">{more.error}</p>}
        {cursor && (
          <Button
            state={more.busy ? 'submitting' : ''}
            onClick={() =>
              void more.run(async () => {
                const r = await api.get<{ logs: LogEntryDto[]; nextBefore: number | null }>(
                  query(cursor),
                );
                setExtra((e) => [...e, ...r.logs]);
                setNext(r.nextBefore);
              })
            }
          >
            Plus ancien
          </Button>
        )}
      </PanelWindowBody>
    </Window>
  );
}

function AuditTab() {
  const audit = useLoad(() => api.get<{ entries: AuditEntryDto[] }>('/api/admin/audit?limit=100'));
  return (
    <Window className="panel-window">
      <WindowHeader>
        <h2>Journal d’audit des actions admin</h2>
      </WindowHeader>
      <PanelWindowBody>
        {audit.loading && !audit.data ? (
          <PanelLoading />
        ) : audit.error ? (
          <PanelError error={audit.error} onRetry={() => void audit.reload()} />
        ) : (audit.data?.entries ?? []).length === 0 ? (
          <PanelEmpty>Aucune action enregistrée.</PanelEmpty>
        ) : (
          <div className="panel-table-wrapper">
            <table className="panel-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Par</th>
                  <th>Action</th>
                  <th>Compte visé</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {audit.data!.entries.map((a) => (
                  <tr key={a.id}>
                    <td>{fmtDateTime(a.createdAt)}</td>
                    <td>{a.actorName ?? '—'}</td>
                    <td>{a.action}</td>
                    <td>{a.targetUserName ?? '—'}</td>
                    <td className="panel-mono">{a.ip ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelWindowBody>
    </Window>
  );
}

function RefreshWindow() {
  const action = useAction();
  const [sent, setSent] = useState(false);
  const { confirm, confirmPopUp } = useConfirm();
  return (
    <Window className="panel-window">
      <WindowHeader>
        <h2>Rechargement des applications</h2>
      </WindowHeader>
      <PanelWindowBody>
        <p className="panel-muted">
          Les applications ouvertes se rechargent déjà après chaque mise à jour. Cet ordre force le
          rechargement de tous les appareils connectés, dans la minute.
        </p>
        {action.error && <p className="panel-form-error">{action.error}</p>}
        <Button
          state={action.busy ? 'submitting' : ''}
          onClick={async () => {
            if (
              !(await confirm('Recharger la page de tous les utilisateurs connectés ?', {
                confirmLabel: 'Recharger',
              }))
            ) {
              return;
            }
            void action.run(async () => {
              await api.post('/api/admin/refresh');
              setSent(true);
            });
          }}
        >
          {sent ? 'Ordre envoyé' : 'Forcer le rechargement'}
        </Button>
        {confirmPopUp}
      </PanelWindowBody>
    </Window>
  );
}

/** Version nécessaire de l'application Android : en dessous, elle n'affiche plus que son écran de mise à jour. */
function AndroidWindow() {
  const minimum = useLoad(() => api.get<AdminAndroidMinimum>('/api/admin/android-minimum'));
  const action = useAction();
  const [draft, setDraft] = useState<string | null>(null);
  const { confirm, confirmPopUp } = useConfirm();
  const current = minimum.data?.version ?? null;
  const published = minimum.data?.published ?? null;
  const value = draft ?? current ?? '';
  const next = value.trim() || null;

  const save = async () => {
    const parsed = next === null ? null : androidVersionSchema.safeParse(next);
    if (parsed && !parsed.success) {
      action.setError(parsed.error.issues[0]!.message);
      return;
    }
    const message = next
      ? `Les applications Android plus anciennes que la ${next} seront bloquées sur l’écran de mise à jour.`
      : 'Toutes les versions de l’application Android seront de nouveau acceptées.';
    if (!(await confirm(message, { confirmLabel: 'Enregistrer' }))) return;
    void action.run(async () => {
      await api.put('/api/admin/android-minimum', { version: next });
      await minimum.reload();
      setDraft(null);
    });
  };

  return (
    <Window className="panel-window">
      <WindowHeader>
        <h2>Application Android</h2>
      </WindowHeader>
      <PanelWindowBody>
        {minimum.loading && !minimum.data ? (
          <PanelLoading />
        ) : minimum.error ? (
          <PanelError error={minimum.error} onRetry={() => void minimum.reload()} />
        ) : (
          <form
            className="panel-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <p className="panel-muted">
              Une application plus ancienne que la version nécessaire n’affiche plus que sa mise à
              jour. Laissez vide pour accepter toutes les versions.
            </p>
            <label className="panel-field">
              <span>Version nécessaire</span>
              <TextInput
                textType="text"
                placeholder="Aucune (ex. 1.2.0)"
                value={value}
                enterKeyHint="done"
                autoComplete="off"
                maxLength={20}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
              />
            </label>
            <p className="panel-muted">
              {published
                ? `Dernière version publiée : ${published}`
                : 'Aucune version Android n’est publiée.'}
            </p>
            {action.error && <p className="panel-form-error">{action.error}</p>}
            <Button
              buttonType="submit"
              state={action.busy ? 'submitting' : ''}
              disabled={next === current}
            >
              Enregistrer
            </Button>
          </form>
        )}
        {confirmPopUp}
      </PanelWindowBody>
    </Window>
  );
}

function SyncTab() {
  const sync = useLoad(() => api.get<{ sync: SyncStatusDto[] }>('/api/admin/sync-status'));
  return (
    <Window className="panel-window">
      <WindowHeader>
        <h2>État des synchronisations</h2>
      </WindowHeader>
      <PanelWindowBody>
        {sync.loading && !sync.data ? (
          <PanelLoading />
        ) : sync.error ? (
          <PanelError error={sync.error} onRetry={() => void sync.reload()} />
        ) : (sync.data?.sync ?? []).length === 0 ? (
          <PanelEmpty>Aucune synchronisation pour le moment.</PanelEmpty>
        ) : (
          <div className="panel-table-wrapper">
            <table className="panel-table">
              <thead>
                <tr>
                  <th>Utilisateur</th>
                  <th>Type</th>
                  <th>Dernière synchro</th>
                  <th>Statut</th>
                </tr>
              </thead>
              <tbody>
                {sync.data!.sync.map((s) => (
                  <tr key={`${s.userId}-${s.kind}`}>
                    <td>{s.userName}</td>
                    <td>{s.kind === 'ecoledirecte' ? 'École Directe' : 'Gmail'}</td>
                    <td>{s.lastSyncAt ? fmtDateTime(s.lastSyncAt) : 'jamais'}</td>
                    <td>
                      {s.lastStatus === 'ok' ? (
                        <span className="panel-status ok">OK</span>
                      ) : s.lastStatus === 'error' ? (
                        <span className="panel-status ko">erreur : {s.lastError}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelWindowBody>
    </Window>
  );
}

export function AdminPage() {
  const [tab, setTab] = useState<Tab>('users');
  const { unlocked, trusted, requestUnlock, unlockPopUp } = useAdminUnlock();
  return (
    <div id="admin" className="panel-page">
      <div className="panel-admin-tabs">
        <PanelToolbar
          tabs={
            <Tabs
              tabs={[...TABS]}
              displayedTabs={['Comptes', 'Annonces', 'Journaux', 'Audit', 'Synchronisations']}
              selected={tab}
              fieldsetName="admin-tabs"
              onChange={(v: Tab) => setTab(v)}
            />
          }
        />
      </div>
      {tab === 'users' ? (
        <UsersTab unlocked={unlocked} trusted={trusted} requestUnlock={requestUnlock} />
      ) : (
        <WindowsContainer key={String(unlocked)} name={unlocked ? `admin-${tab}` : 'admin-locked'}>
          {!unlocked ? (
            <WindowsLayout direction="row" ultimateContainer={true}>
              <LockedWindow trusted={trusted} onUnlock={() => void requestUnlock()} />
            </WindowsLayout>
          ) : tab === 'announcements' ? (
            <AnnouncementsTab />
          ) : (
            <WindowsLayout direction="row" ultimateContainer={true}>
              {tab === 'logs' ? (
                <LogsTab />
              ) : tab === 'audit' ? (
                <AuditTab />
              ) : (
                <>
                  <SyncTab />
                  <RefreshWindow />
                  <AndroidWindow />
                </>
              )}
            </WindowsLayout>
          )}
        </WindowsContainer>
      )}
      {unlockPopUp}
    </div>
  );
}
