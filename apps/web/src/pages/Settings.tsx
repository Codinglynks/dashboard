import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type {
  AccountInfo,
  EdStatus,
  GoogleFeature,
  GoogleStatus,
  IdentityInfo,
} from '@panel/shared';
import { api } from '../api';
import { EdBrowserPanel } from '../components/EdBrowserPanel';
import { EdForm } from '../components/EdForm';
import { SecuritySection } from '../components/Security';
import { TimeRulesSection } from '../components/TimeRules';
import { fmtDateTime } from '../format';
import { useSession } from '../session';
import { Alert, Badge, Button, Card, ErrorBox, Field, Spinner, useAction, useLoad } from '../ui';

const PROVIDER_LABEL = {
  password: 'Identifiant + mot de passe',
  google: 'Google',
  ecoledirecte: 'École Directe',
} as const;

const GOOGLE_NOTICES: Record<
  string,
  { tone: 'ok' | 'warn' | 'danger'; text: (p: URLSearchParams) => string }
> = {
  ok: { tone: 'ok', text: () => 'Google connecté.' },
  partial: {
    tone: 'warn',
    text: (p) =>
      `Autorisation incomplète : vous avez décoché une permission (${p.get('missing') ?? ''}). La fonctionnalité correspondante reste désactivée ; relancez la connexion et cochez toutes les cases.`,
  },
  error: {
    tone: 'danger',
    text: (p) =>
      ({
        google_already_linked: 'Ce compte Google est déjà rattaché à un autre utilisateur.',
        google_account_mismatch:
          'Un autre compte Google est déjà rattaché : détachez-le avant d’en connecter un autre.',
        access_denied: 'Autorisation refusée.',
      })[p.get('reason') ?? ''] ?? 'La connexion Google a échoué.',
  },
};

function GoogleSection() {
  const status = useLoad(() => api.get<GoogleStatus>('/api/google/status'));
  const { busy, error, run } = useAction();
  const s = status.data;

  const connect = (feature: GoogleFeature | null) =>
    run(async () => {
      const { url } = await api.post<{ url: string }>('/api/google/connect', { feature });
      window.location.assign(url);
    });

  const rows: { feature: GoogleFeature; label: string; help: string; requires?: GoogleFeature }[] =
    [
      {
        feature: 'calendar',
        label: 'Google Calendar',
        help: 'Voir votre agenda, calculer vos créneaux libres et créer des événements (sur validation).',
      },
      {
        feature: 'gmail',
        label: 'Gmail (lecture)',
        help: 'Lister vos mails récents et non lus. Le contenu n’est jamais enregistré.',
      },
      {
        feature: 'gmail_send',
        label: 'Gmail (envoi)',
        help: 'Envoyer un mail depuis Panel. Optionnel.',
        requires: 'gmail',
      },
    ];

  return (
    <Card title="Connexions Google">
      {status.loading && !s && <Spinner />}
      <ErrorBox error={status.error} />
      {s && !s.enabled && (
        <p className="empty">
          L'intégration Google n'est pas configurée sur cette instance (GOOGLE_CLIENT_ID /
          GOOGLE_CLIENT_SECRET omis) : elle est ignorée. Le reste de l'application fonctionne
          normalement.
        </p>
      )}
      {s && s.enabled && (
        <>
          {s.linked ? (
            <p className="empty">
              Compte Google : <strong>{s.email ?? 'rattaché'}</strong>
            </p>
          ) : (
            <p className="empty">
              Aucun compte Google rattaché. Activer une fonctionnalité le rattache automatiquement.
            </p>
          )}
          {s.needsReauth && (
            <Alert tone="warn">
              La connexion a expiré ou a été révoquée côté Google : reconnectez les fonctionnalités.
            </Alert>
          )}
          <ul className="list">
            {rows.map((r) => {
              const on = s.features[r.feature];
              const blocked = r.requires ? !s.features[r.requires] : false;
              return (
                <li key={r.feature} className="item">
                  <div className="main">
                    <div className="title">
                      {r.label} {on ? <Badge tone="ok">Activé</Badge> : <Badge>Désactivé</Badge>}
                    </div>
                    <div className="meta">{r.help}</div>
                  </div>
                  <Button
                    small
                    variant={on ? 'subtle' : 'primary'}
                    disabled={blocked}
                    busy={busy}
                    onClick={() => void connect(r.feature)}
                  >
                    {on ? 'Reconnecter' : 'Connecter'}
                  </Button>
                </li>
              );
            })}
          </ul>
          <ErrorBox error={error} />
          {s.linked && (
            <div className="btn-row">
              <Button
                variant="danger"
                small
                onClick={() => {
                  if (window.confirm('Révoquer l’accès à Calendar et Gmail ?')) {
                    void run(async () => {
                      await api.post('/api/google/revoke');
                      await status.reload();
                    });
                  }
                }}
              >
                Révoquer l'accès à Calendar et Gmail
              </Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function EdSection() {
  const status = useLoad(() => api.get<EdStatus>('/api/ecoledirecte/status'));
  const config = useLoad(() => api.get<{ edServerEnabled: boolean }>('/api/auth/config'));
  const [browserMode, setBrowserMode] = useState(false);
  const [reconnect, setReconnect] = useState(false);
  const { busy, error, run } = useAction();
  const [msg, setMsg] = useState<string | null>(null);
  const s = status.data;
  if (!s)
    return (
      <Card title="École Directe">
        {status.loading ? <Spinner /> : <ErrorBox error={status.error} />}
      </Card>
    );

  const serverAvailable = config.data?.edServerEnabled === true;
  // Mode navigateur par défaut ; mode serveur seulement si un relais ED_API_BASE est configuré.
  // Si un proxy/relais est configuré (ED_API_BASE), le mode serveur est le défaut : connexion par
  // École Directe et synchro par cron. Le mode navigateur reste disponible.
  const useBrowser =
    s.mode === 'browser' || (s.mode === null && !(serverAvailable && !browserMode));

  if (useBrowser) {
    return (
      <Card title="École Directe">
        {s.mode === null && serverAvailable && (
          <Button small variant="ghost" onClick={() => setBrowserMode(false)}>
            Utiliser plutôt le mode serveur (proxy)
          </Button>
        )}
        <EdBrowserPanel status={s} onChanged={() => void status.reload()} />
      </Card>
    );
  }

  return (
    <Card title="École Directe">
      {!s.linked && (
        <>
          <Button small variant="ghost" onClick={() => setBrowserMode(true)}>
            Utiliser plutôt le mode navigateur
          </Button>
          <p className="empty">
            Rattachez votre compte via le relais serveur pour importer devoirs et notes.
          </p>
          <EdForm mode="link" onDone={() => void status.reload()} />
        </>
      )}
      {s.linked && (
        <>
          <p className="empty">
            Compte : <strong>{s.displayName}</strong>
          </p>
          {s.needsReauth && (
            <Alert tone="warn">
              Session expirée : reconnectez-vous (le mot de passe n'est jamais stocké).
            </Alert>
          )}
          {s.students.length > 1 && (
            <Field label="Élève affiché">
              <select
                value={s.selectedStudentId ?? ''}
                onChange={(e) =>
                  void run(async () => {
                    await api.put('/api/ecoledirecte/student', {
                      studentId: Number(e.target.value),
                    });
                    await status.reload();
                  })
                }
              >
                <option value="" disabled>
                  Choisir…
                </option>
                {s.students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                    {st.className ? ` (${st.className})` : ''}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="meta">
            Dernière synchro : {s.lastSyncAt ? fmtDateTime(s.lastSyncAt) : 'jamais'}
            {s.lastStatus === 'error' && <Badge tone="danger">erreur : {s.lastError}</Badge>}
            {s.lastStatus === 'ok' && <Badge tone="ok">OK</Badge>}
          </div>
          {msg && <Alert tone="ok">{msg}</Alert>}
          <ErrorBox error={error} />
          <div className="btn-row">
            <Button
              variant="primary"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  const r = await api.post<{ homework: number; grades: number }>(
                    '/api/ecoledirecte/sync',
                  );
                  setMsg(`${r.homework} devoir(s) et ${r.grades} note(s) synchronisés.`);
                  await status.reload();
                })
              }
            >
              Synchroniser
            </Button>
            <Button onClick={() => setReconnect(!reconnect)}>Se reconnecter</Button>
          </div>
          {reconnect && (
            <EdForm
              mode="link"
              onDone={() => {
                setReconnect(false);
                void status.reload();
              }}
            />
          )}
        </>
      )}
    </Card>
  );
}

function LoginMethods() {
  const account = useLoad(() => api.get<AccountInfo>('/api/account'));
  const config = useLoad(() => api.get<{ googleEnabled: boolean }>('/api/auth/config'));
  const { busy, error, run } = useAction();
  const a = account.data;
  if (!a)
    return (
      <Card title="Méthodes de connexion">
        {account.loading ? <Spinner /> : <ErrorBox error={account.error} />}
      </Card>
    );

  const has = (p: IdentityInfo['provider']) => a.identities.some((i) => i.provider === p);
  const unlink = (i: IdentityInfo) => {
    if (!window.confirm(`Détacher « ${PROVIDER_LABEL[i.provider]} » de votre compte ?`)) return;
    void run(async () => {
      await api.del(`/api/account/identities/${i.id}`);
      await account.reload();
    });
  };

  return (
    <Card title="Méthodes de connexion">
      <p className="empty">
        Toutes ces méthodes mènent au même compte. Seules les identités rattachées peuvent se
        connecter.
      </p>
      <ul className="list">
        {a.identities.map((i) => (
          <li key={i.id} className="item">
            <div className="main">
              <div className="title">{PROVIDER_LABEL[i.provider]}</div>
              <div className="meta">
                {i.label} · ajouté le {fmtDateTime(i.createdAt)}
              </div>
            </div>
            <Button
              small
              variant="danger"
              disabled={a.identities.length <= 1}
              onClick={() => unlink(i)}
            >
              Détacher
            </Button>
          </li>
        ))}
      </ul>
      <ErrorBox error={error} />
      <div className="btn-row">
        {!has('google') && config.data?.googleEnabled && (
          <Button
            busy={busy}
            onClick={() =>
              void run(async () => {
                const { url } = await api.post<{ url: string }>('/api/google/connect', {
                  feature: null,
                });
                window.location.assign(url);
              })
            }
          >
            Rattacher Google
          </Button>
        )}
      </div>
      <p className="empty">
        École Directe se rattache dans la carte « École Directe » ci-dessous. Rattaché depuis le
        navigateur, il sert à importer devoirs et notes mais pas à se connecter.
      </p>
    </Card>
  );
}

export function Settings() {
  const [params, setParams] = useSearchParams();
  const { user, refresh } = useSession();
  const [name, setName] = useState(user?.displayName ?? '');
  const profile = useAction();
  const sessions = useAction();
  const gNotice = params.get('google') ? GOOGLE_NOTICES[params.get('google') as string] : undefined;

  return (
    <div className="page">
      <h1>Réglages</h1>
      {gNotice && (
        <Alert
          tone={gNotice.tone}
          action={
            <Button small variant="ghost" onClick={() => setParams({}, { replace: true })}>
              OK
            </Button>
          }
        >
          {gNotice.text(params)}
        </Alert>
      )}
      <div className="grid two">
        <LoginMethods />
        <GoogleSection />
        <EdSection />
        <SecuritySection />
        <TimeRulesSection />
        <Card title="Profil et sessions">
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void profile.run(async () => {
                await api.patch('/api/account/profile', { displayName: name });
                await refresh();
              });
            }}
          >
            <Field label="Nom affiché">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={60}
              />
            </Field>
            <ErrorBox error={profile.error} />
            <Button type="submit" busy={profile.busy}>
              Enregistrer
            </Button>
          </form>
          <ErrorBox error={sessions.error} />
          <Button
            onClick={() => void sessions.run(() => api.post('/api/account/sessions/revoke-others'))}
            busy={sessions.busy}
          >
            Déconnecter mes autres appareils
          </Button>
        </Card>
      </div>
    </div>
  );
}
