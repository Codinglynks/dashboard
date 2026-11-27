import { useState } from 'react';
import type {
  AdminInvitation,
  AdminUser,
  AuditEntryDto,
  LinkResponse,
  LogEntryDto,
  Role,
  SyncStatusDto,
} from '@panel/shared';
import { api } from '../api';
import { fmtDateTime } from '../format';
import {
  Alert,
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  Spinner,
  useAction,
  useLoad,
} from '../ui';

type Tab = 'users' | 'logs' | 'audit' | 'sync';

const PROVIDER = {
  password: 'Mot de passe',
  google: 'Google',
  ecoledirecte: 'École Directe',
} as const;

function LinkBox({ link, onClose }: { link: LinkResponse; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Alert
      tone="ok"
      action={
        <Button small variant="ghost" onClick={onClose}>
          Fermer
        </Button>
      }
    >
      <div>
        Lien à usage unique (expire le {fmtDateTime(link.expiresAt)}). Il ne sera plus affiché.
        <div className="mono" style={{ margin: '6px 0' }}>
          {link.url}
        </div>
        <Button
          small
          onClick={() => {
            void navigator.clipboard?.writeText(link.url).then(() => setCopied(true));
          }}
        >
          {copied ? 'Copié ✓' : 'Copier le lien'}
        </Button>
      </div>
    </Alert>
  );
}

function UsersTab() {
  const users = useLoad(() => api.get<{ users: AdminUser[] }>('/api/admin/users'));
  const invites = useLoad(() =>
    api.get<{ invitations: AdminInvitation[] }>('/api/admin/invitations'),
  );
  const [link, setLink] = useState<LinkResponse | null>(null);
  const [role, setRole] = useState<Role>('user');
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();

  const act = (fn: () => Promise<unknown>) =>
    run(async () => {
      await fn();
      await Promise.all([users.reload(), invites.reload()]);
    });

  return (
    <>
      {link && <LinkBox link={link} onClose={() => setLink(null)} />}
      <ErrorBox error={error} />
      <div className="grid two">
        <Card title="Inviter quelqu'un">
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                setLink(
                  await api.post<LinkResponse>('/api/admin/invitations', {
                    role,
                    note: note || undefined,
                    ttlHours: 72,
                  }),
                );
                setNote('');
              });
            }}
          >
            <Field label="Note (facultatif)" hint="Pour vous y retrouver, ex. le prénom.">
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} />
            </Field>
            <Field label="Rôle">
              <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="user">Utilisateur</option>
                <option value="admin">Administrateur</option>
              </select>
            </Field>
            <Button variant="primary" type="submit" busy={busy}>
              Générer un lien d'invitation (72 h)
            </Button>
          </form>
        </Card>

        <Card title={`Liens en attente (${invites.data?.invitations.length ?? 0})`}>
          {invites.data?.invitations.length === 0 && <Empty>Aucun lien en attente.</Empty>}
          <ul className="list">
            {invites.data?.invitations.map((i) => (
              <li key={i.id} className="item">
                <div className="main">
                  <div className="title">
                    {i.kind === 'reset'
                      ? `Réinitialisation — ${i.targetUserName}`
                      : `Invitation ${i.role === 'admin' ? '(admin)' : ''}`}
                  </div>
                  <div className="meta">
                    {i.note} · expire le {fmtDateTime(i.expiresAt)}
                  </div>
                </div>
                <Button
                  small
                  variant="danger"
                  onClick={() => void act(() => api.del(`/api/admin/invitations/${i.id}`))}
                >
                  Révoquer
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Comptes">
        {users.loading && !users.data && <Spinner />}
        <ErrorBox error={users.error} />
        <ul className="list">
          {users.data?.users.map((u) => (
            <li key={u.id} className="item" style={{ flexDirection: 'column' }}>
              <div className="row" style={{ width: '100%', justifyContent: 'space-between' }}>
                <div>
                  <span className="title">{u.displayName}</span>{' '}
                  <Badge tone={u.role === 'admin' ? 'info' : 'neutral'}>{u.role}</Badge>{' '}
                  {u.active ? (
                    <Badge tone="ok">actif</Badge>
                  ) : (
                    <Badge tone="danger">désactivé</Badge>
                  )}
                </div>
                <div className="btn-row">
                  {u.active ? (
                    <Button
                      small
                      variant="danger"
                      onClick={() =>
                        window.confirm(`Désactiver ${u.displayName} ?`) &&
                        void act(() => api.post(`/api/admin/users/${u.id}/deactivate`))
                      }
                    >
                      Désactiver
                    </Button>
                  ) : (
                    <Button
                      small
                      onClick={() =>
                        void act(() => api.post(`/api/admin/users/${u.id}/reactivate`))
                      }
                    >
                      Réactiver
                    </Button>
                  )}
                  <Button
                    small
                    onClick={() =>
                      void act(async () =>
                        setLink(
                          await api.post<LinkResponse>(`/api/admin/users/${u.id}/reset-password`),
                        ),
                      )
                    }
                  >
                    Réinitialiser le mot de passe
                  </Button>
                  <Button
                    small
                    onClick={() =>
                      void act(() =>
                        api.patch(`/api/admin/users/${u.id}/role`, {
                          role: u.role === 'admin' ? 'user' : 'admin',
                        }),
                      )
                    }
                  >
                    {u.role === 'admin' ? 'Retirer admin' : 'Passer admin'}
                  </Button>
                </div>
              </div>
              <div className="meta" style={{ width: '100%' }}>
                Créé le {fmtDateTime(u.createdAt)}
                {u.identities.map((i) => (
                  <span key={i.id} className="row" style={{ gap: 4 }}>
                    <Badge>
                      {PROVIDER[i.provider]}
                      {i.label ? ` · ${i.label}` : ''}
                    </Badge>
                    <Button
                      small
                      variant="ghost"
                      aria-label={`Délier ${PROVIDER[i.provider]}`}
                      onClick={() =>
                        window.confirm(
                          `Délier « ${PROVIDER[i.provider]} » de ${u.displayName} ?`,
                        ) && void act(() => api.del(`/api/admin/users/${u.id}/identities/${i.id}`))
                      }
                    >
                      délier
                    </Button>
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <p className="empty">
          Vous gérez les comptes, jamais leur contenu : tâches, mails, agenda et notes ne sont pas
          accessibles aux administrateurs.
        </p>
      </Card>
    </>
  );
}

const LEVEL_TONE = { info: 'neutral', warn: 'warn', error: 'danger' } as const;

function LogsTab() {
  const [filters, setFilters] = useState({ category: '', level: '', event: '', method: '' });
  const [applied, setApplied] = useState(filters);
  const [extra, setExtra] = useState<LogEntryDto[]>([]);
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
  const [next, setNext] = useState<number | null | undefined>(undefined);
  const rows = [...(logs.data?.logs ?? []), ...extra];
  const cursor = next === undefined ? (logs.data?.nextBefore ?? null) : next;

  return (
    <Card title="Logs techniques">
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          setExtra([]);
          setNext(undefined);
          setApplied(filters);
        }}
      >
        <select
          aria-label="Catégorie"
          value={filters.category}
          onChange={(e) => setFilters({ ...filters, category: e.target.value })}
          style={{ width: 'auto' }}
        >
          <option value="">Toutes catégories</option>
          <option value="auth">Connexions</option>
          <option value="sync">Synchros</option>
          <option value="server">Erreurs serveur</option>
          <option value="admin">Admin</option>
        </select>
        <select
          aria-label="Niveau"
          value={filters.level}
          onChange={(e) => setFilters({ ...filters, level: e.target.value })}
          style={{ width: 'auto' }}
        >
          <option value="">Tous niveaux</option>
          <option value="info">info</option>
          <option value="warn">warn</option>
          <option value="error">error</option>
        </select>
        <select
          aria-label="Méthode"
          value={filters.method}
          onChange={(e) => setFilters({ ...filters, method: e.target.value })}
          style={{ width: 'auto' }}
        >
          <option value="">Toutes méthodes</option>
          <option value="password">Mot de passe</option>
          <option value="google">Google</option>
          <option value="ecoledirecte">École Directe</option>
        </select>
        <input
          aria-label="Événement"
          placeholder="événement (ex. login_failed)"
          value={filters.event}
          onChange={(e) => setFilters({ ...filters, event: e.target.value })}
          style={{ width: 220 }}
        />
        <Button type="submit" variant="primary">
          Filtrer
        </Button>
      </form>
      {logs.loading && <Spinner />}
      <ErrorBox error={logs.error} />
      {!logs.loading && rows.length === 0 && <Empty>Aucune entrée.</Empty>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Niveau</th>
              <th>Événement</th>
              <th>Méthode</th>
              <th>IP</th>
              <th>Utilisateur</th>
              <th>Détail</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id}>
                <td>{fmtDateTime(l.createdAt)}</td>
                <td>
                  <Badge tone={LEVEL_TONE[l.level]}>{l.level}</Badge>
                </td>
                <td>
                  {l.category} / {l.event}
                </td>
                <td>{l.method ?? ''}</td>
                <td className="mono">{l.ip ?? ''}</td>
                <td>{l.userName ?? ''}</td>
                <td className="mono">{l.detail ? JSON.stringify(l.detail) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cursor && (
        <Button
          busy={more.busy}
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
          Charger plus
        </Button>
      )}
      <p className="empty">
        Les logs ne contiennent jamais de mot de passe, jeton, réponse de QCM ni contenu de mail.
        Purge automatique après 90 jours.
      </p>
    </Card>
  );
}

function AuditTab() {
  const audit = useLoad(() => api.get<{ entries: AuditEntryDto[] }>('/api/admin/audit?limit=100'));
  return (
    <Card title="Journal d'audit des actions admin">
      {audit.loading && <Spinner />}
      <ErrorBox error={audit.error} />
      {audit.data?.entries.length === 0 && <Empty>Aucune action enregistrée.</Empty>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Admin</th>
              <th>Action</th>
              <th>Cible</th>
              <th>IP</th>
              <th>Détail</th>
            </tr>
          </thead>
          <tbody>
            {audit.data?.entries.map((e) => (
              <tr key={e.id}>
                <td>{fmtDateTime(e.createdAt)}</td>
                <td>{e.actorName}</td>
                <td>{e.action}</td>
                <td>{e.targetUserName ?? ''}</td>
                <td className="mono">{e.ip}</td>
                <td className="mono">{e.detail ? JSON.stringify(e.detail) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function SyncTab() {
  const sync = useLoad(() => api.get<{ sync: SyncStatusDto[] }>('/api/admin/sync-status'));
  return (
    <Card
      title="État des synchronisations"
      action={
        <Button small onClick={() => void sync.reload()}>
          Actualiser
        </Button>
      }
    >
      {sync.loading && <Spinner />}
      <ErrorBox error={sync.error} />
      {sync.data?.sync.length === 0 && <Empty>Aucune synchronisation enregistrée.</Empty>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Utilisateur</th>
              <th>Source</th>
              <th>Dernière synchro</th>
              <th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {sync.data?.sync.map((s) => (
              <tr key={`${s.userId}-${s.kind}`}>
                <td>{s.userName}</td>
                <td>{s.kind === 'gmail' ? 'Gmail' : 'École Directe'}</td>
                <td>{s.lastSyncAt ? fmtDateTime(s.lastSyncAt) : '—'}</td>
                <td>
                  {s.lastStatus === 'error' ? (
                    <Badge tone="danger">{s.lastError}</Badge>
                  ) : (
                    <Badge tone="ok">OK</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function Admin() {
  const [tab, setTab] = useState<Tab>('users');
  const tabs: [Tab, string][] = [
    ['users', 'Comptes'],
    ['logs', 'Logs'],
    ['audit', 'Audit'],
    ['sync', 'Synchros'],
  ];
  return (
    <div className="page">
      <h1>Administration</h1>
      <div className="tabs" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'users' && <UsersTab />}
      {tab === 'logs' && <LogsTab />}
      {tab === 'audit' && <AuditTab />}
      {tab === 'sync' && <SyncTab />}
    </div>
  );
}
