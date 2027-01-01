/**
 * Page de connexion : mise en page de la page Login d'EDP, avec les trois méthodes du panel.
 *  - École Directe (QCM compris), par défaut si le relais École Directe est configuré ;
 *  - identifiant Panel + mot de passe ;
 *  - Google (bouton masqué si Google n'est pas configuré).
 * Le code TOTP est demandé quelle que soit la méthode si la double authentification est activée.
 */
import { useEffect, useState } from 'react';
import type { ComponentType, MouseEvent, ReactNode } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { LoginResult } from '@panel/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../session';
import { GoogleLogo, LoadingAnimation, SegmentedControl } from '../../edp/components';
import VLogin from '../../vendor/edp/components/Login/Login';
import VLoginForm from '../../vendor/edp/components/Login/LoginForm';
import { EdLinkForm } from '../EdLinkForm';
import { PrivacyLink } from '../PrivacyLink';
import { fedcmSupported, loginWithFedcm } from './googleFedcm';
import { TotpPopUp } from './TotpPopUp';
import { turnstileHeaders, useTurnstile } from './turnstile';
import './auth.css';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Login = VLogin as ComponentType<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const LoginForm = VLoginForm as ComponentType<any>;

const LOGIN_ERRORS: Record<string, string> = {
  google_not_linked:
    "Ce compte Google n'est rattaché à aucun compte Panel. Connectez-vous autrement puis rattachez-le dans les paramètres.",
  access_denied: 'Connexion Google annulée.',
  invalid_state: 'La connexion Google a expiré, réessayez.',
  google_error: 'Erreur lors de la connexion Google, réessayez.',
  google_disabled: "La connexion Google n'est pas configurée sur cette instance.",
  session_expired: 'Votre session a expiré, reconnectez-vous.',
};

export interface AuthConfig {
  googleEnabled: boolean;
  edServerEnabled: boolean;
  /** Pronote proposé dans les paramètres (DISABLE_PRONOTE absent). */
  pronoteEnabled?: boolean;
  /** Contact de l'administrateur (variable ADMIN_CONTACT_EMAIL de l'API), ou null. */
  contactEmail: string | null;
  /** Clé publique de Turnstile, ou null s'il n'est pas configuré. */
  turnstileSiteKey?: string | null;
}

export function useAuthConfig(): AuthConfig | null {
  const [config, setConfig] = useState<AuthConfig | null>(null);
  useEffect(() => {
    api
      .get<AuthConfig>('/api/auth/config')
      .then(setConfig)
      .catch(() => setConfig({ googleEnabled: false, edServerEnabled: false, contactEmail: null }));
  }, []);
  return config;
}

/** Écran de chargement plein écran (animation de chargement d'EDP). */
export function FullPageLoading() {
  return (
    <div className="panel-full-page-loading" role="status" aria-label="Chargement">
      <LoadingAnimation />
    </div>
  );
}

function PasswordLogin({ onDone }: { onDone: () => Promise<void> }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [state, setState] = useState('');
  const [error, setError] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);

  const submit = async () => {
    setState('Connexion...');
    setError('');
    try {
      const res = await api.post<LoginResult>(
        '/api/auth/login',
        { username, password },
        await turnstileHeaders(),
      );
      if (res.status === 'totp_required') {
        setChallenge(res.challengeId);
        setState('');
      } else {
        setState('Connecté');
        await onDone();
      }
    } catch (err) {
      setState('Échec de la connexion');
      setError(errorMessage(err));
    }
  };

  return (
    <>
      <LoginForm
        id="login-form"
        username={username}
        password={password}
        onUsernameChange={setUsername}
        onPasswordChange={(v: string) => {
          setPassword(v);
          if (state === 'Échec de la connexion') setState('');
        }}
        onSubmit={() => void submit()}
        submitButtonText={state || 'Se connecter'}
        errorMessage={error}
        usernamePlaceholder="Nom d'utilisateur"
        passwordPlaceholder="Mot de passe"
      />
      {challenge && (
        <TotpPopUp
          challengeId={challenge}
          onClose={() => setChallenge(null)}
          onDone={async () => {
            setChallenge(null);
            setState('Connecté');
            await onDone();
          }}
        />
      )}
    </>
  );
}

/**
 * Bouton « Se connecter avec Google » : FedCM quand le navigateur le permet, sinon le lien vers la
 * redirection OAuth. Après un échec de FedCM, le clic suivant suit le lien.
 */
function GoogleButton({
  onDone,
  onTotp,
  onError,
}: {
  onDone: () => Promise<void>;
  onTotp: (challengeId: string) => void;
  onError: (message: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [redirect, setRedirect] = useState(() => !fedcmSupported());

  const click = async (event: MouseEvent) => {
    if (redirect) return;
    event.preventDefault();
    if (pending) return;
    setPending(true);
    onError('');
    try {
      const res = await loginWithFedcm();
      if (!res) {
        setRedirect(true);
        onError(
          "La connexion Google n'a pas abouti. Cliquez à nouveau pour passer par la page de Google.",
        );
      } else if (res.status === 'totp_required') {
        onTotp(res.challengeId);
      } else {
        await onDone();
      }
    } catch (err) {
      // Jeton refusé (format changé, autre compte…) : la redirection reste disponible au clic suivant.
      setRedirect(true);
      onError(errorMessage(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <a
      className="button panel-google-button"
      href="/api/auth/google/login"
      aria-busy={pending}
      onClick={(event) => void click(event)}
    >
      <GoogleLogo className="panel-google-logo" />
      <span>{pending ? 'Connexion...' : 'Se connecter avec Google'}</span>
    </a>
  );
}

/** Pied de page commun aux pages d'authentification, toujours suivi du lien vers la politique de confidentialité. */
export function AuthFooter({ children }: { children?: ReactNode }) {
  return (
    <>
      {children ?? 'Accès sur invitation uniquement.'} <PrivacyLink className="policy-link" />
    </>
  );
}

export function LoginPage() {
  const { user, loading, refresh } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { hash, pathname, search } = useLocation();
  // Retour de Google : le jeton de l'étape TOTP arrive dans le fragment (#totp=…), aussitôt retiré de l'adresse.
  const [googleTotp, setGoogleTotp] = useState(() =>
    new URLSearchParams(hash.slice(1)).get('totp'),
  );
  const config = useAuthConfig();
  useTurnstile(config?.turnstileSiteKey);
  // Message de la connexion par FedCM, qui reste sur la page (null : celui de l'adresse s'applique).
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [method, setMethod] = useState<'password' | 'ecoledirecte'>('ecoledirecte');

  useEffect(() => {
    api
      .get<{ needsBootstrap: boolean }>('/api/auth/bootstrap')
      .then((r) => setNeedsSetup(r.needsBootstrap))
      .catch(() => setNeedsSetup(false));
  }, []);

  useEffect(() => {
    if (hash) navigate({ pathname, search }, { replace: true });
  }, [hash, navigate, pathname, search]);

  if (loading || !config) return <FullPageLoading />;
  if (user) return <Navigate to="/app" replace />;
  if (needsSetup) return <Navigate to="/setup" replace />;

  const done = async () => {
    await refresh();
    navigate('/app', { replace: true });
  };
  const urlError = params.get('error');
  const alert =
    googleError ?? (urlError ? (LOGIN_ERRORS[urlError] ?? 'Connexion impossible.') : '');

  return (
    <Login footer={<AuthFooter />}>
      {alert && (
        <p className="panel-auth-alert" role="alert">
          {alert}
        </p>
      )}
      {config.edServerEnabled && (
        <SegmentedControl
          id="login-method"
          className="panel-login-method"
          segments={['ecoledirecte', 'password']}
          displayedSegments={['École Directe', 'Compte Panel']}
          selected={method}
          fieldsetName="login-method"
          onChange={(value: 'password' | 'ecoledirecte') => setMethod(value)}
        />
      )}
      {method === 'password' || !config.edServerEnabled ? (
        <PasswordLogin onDone={done} />
      ) : (
        <EdLinkForm mode="login" id="login-form" onDone={done} />
      )}
      {config.googleEnabled && (
        <>
          <div className="panel-login-divider">
            <span>ou</span>
          </div>
          <GoogleButton onDone={done} onTotp={setGoogleTotp} onError={setGoogleError} />
        </>
      )}
      <p className="panel-login-consent">
        En vous connectant, vous acceptez la <PrivacyLink>politique de confidentialité</PrivacyLink>
        .
      </p>
      {googleTotp && (
        <TotpPopUp challengeId={googleTotp} onClose={() => setGoogleTotp(null)} onDone={done} />
      )}
    </Login>
  );
}
