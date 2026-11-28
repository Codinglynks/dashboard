import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import type { LoginResult } from '@panel/shared';
import { api } from '../api';
import { BrowserLogin } from '../components/EdBrowserPanel';
import { EdForm } from '../components/EdForm';
import { useSession } from '../session';
import { Alert, Button, ErrorBox, Field, Spinner, useAction } from '../ui';

const LOGIN_ERRORS: Record<string, string> = {
  google_not_linked:
    "Ce compte Google n'est rattaché à aucun compte Panel. Connectez-vous autrement puis rattachez-le dans « Réglages ».",
  access_denied: 'Connexion Google annulée.',
  invalid_state: 'La connexion Google a expiré, réessayez.',
  google_error: 'Erreur lors de la connexion Google, réessayez.',
  google_disabled: "La connexion Google n'est pas configurée sur cette instance.",
  session_expired: 'Votre session a expiré, reconnectez-vous.',
};

type Tab = 'password' | 'ecoledirecte';

export function Login() {
  const { user, loading, refresh } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>('password');
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [edServer, setEdServer] = useState(false);
  const [edBrowser, setEdBrowser] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();

  useEffect(() => {
    api
      .get<{ googleEnabled: boolean; edServerEnabled: boolean; edBrowserLogin: boolean }>(
        '/api/auth/config',
      )
      .then((r) => {
        setGoogleEnabled(r.googleEnabled);
        setEdServer(r.edServerEnabled);
        setEdBrowser(r.edBrowserLogin);
      })
      .catch(() => undefined);
    api
      .get<{ needsBootstrap: boolean }>('/api/auth/bootstrap')
      .then((r) => setNeedsSetup(r.needsBootstrap))
      .catch(() => setNeedsSetup(false));
  }, []);

  if (loading)
    return (
      <div className="center">
        <Spinner />
      </div>
    );
  if (user) return <Navigate to="/" replace />;
  if (needsSetup) return <Navigate to="/setup" replace />;

  const done = async () => {
    await refresh();
    navigate('/', { replace: true });
  };
  const urlError = params.get('error');

  return (
    <div className="center">
      <div className="auth-box">
        <h1>Panel</h1>
        {urlError && (
          <Alert tone="danger">{LOGIN_ERRORS[urlError] ?? 'Connexion impossible.'}</Alert>
        )}
        <div className="card">
          <div className="tabs" role="tablist">
            <button
              role="tab"
              aria-selected={tab === 'password'}
              onClick={() => setTab('password')}
            >
              Identifiant
            </button>
            {(edServer || edBrowser) && (
              <button
                role="tab"
                aria-selected={tab === 'ecoledirecte'}
                onClick={() => setTab('ecoledirecte')}
              >
                École Directe
              </button>
            )}
          </div>

          {tab === 'password' && !challenge && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  const res = await api.post<LoginResult>('/api/auth/login', {
                    username,
                    password,
                  });
                  if (res.status === 'totp_required') setChallenge(res.challengeId);
                  else await done();
                });
              }}
            >
              <Field label="Nom d'utilisateur">
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  required
                />
              </Field>
              <Field label="Mot de passe">
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </Field>
              <ErrorBox error={error} />
              <Button variant="primary" type="submit" busy={busy}>
                Se connecter
              </Button>
            </form>
          )}

          {tab === 'password' && challenge && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await api.post('/api/auth/login/totp', { challengeId: challenge, code });
                  await done();
                });
              }}
            >
              <Field
                label="Code de double authentification"
                hint="Code à 6 chiffres de votre application d'authentification."
              >
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  autoFocus
                />
              </Field>
              <ErrorBox error={error} />
              <div className="btn-row">
                <Button variant="primary" type="submit" busy={busy}>
                  Valider
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setChallenge(null);
                    setCode('');
                  }}
                >
                  Retour
                </Button>
              </div>
            </form>
          )}

          {tab === 'ecoledirecte' &&
            (edServer ? (
              <EdForm mode="login" onDone={() => void done()} />
            ) : (
              <>
                <p className="empty">
                  Connexion vérifiée par votre navigateur (via Corsfix). Le compte École Directe
                  doit déjà être rattaché à un compte Panel.
                </p>
                <BrowserLogin
                  onDone={async ({ account, fa }) => {
                    await api.post('/api/auth/ecoledirecte/browser-login', {
                      account: {
                        id: account.id,
                        accountType: account.accountType,
                        displayName: account.displayName,
                        students: account.students,
                      },
                      ...(fa ? { fa } : {}),
                    });
                    await done();
                  }}
                />
              </>
            ))}

          {googleEnabled && (
            <>
              <div className="divider">ou</div>
              <a
                className="btn btn-subtle"
                href="/api/auth/google/login"
                style={{ textAlign: 'center', textDecoration: 'none' }}
              >
                Se connecter avec Google
              </a>
            </>
          )}
        </div>
        <p className="empty">
          Accès sur invitation uniquement. <Link to="/setup">Première installation ?</Link>
        </p>
      </div>
    </div>
  );
}
