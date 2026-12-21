/**
 * Page de connexion : mise en page de la page Login d'EDP, avec les trois méthodes du panel.
 *  - École Directe (QCM compris), par défaut si le relais École Directe est configuré ;
 *  - identifiant Panel + mot de passe, puis code TOTP si la double authentification est activée ;
 *  - Google (bouton masqué si Google n'est pas configuré).
 */
import { useEffect, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import type { LoginResult } from '@panel/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../session';
import {
  GoogleLogo,
  LoadingAnimation,
  SegmentedControl,
  TextInput,
  Button,
} from '../../edp/components';
import { PanelModal } from '../ui';
import VLogin from '../../vendor/edp/components/Login/Login';
import VLoginForm from '../../vendor/edp/components/Login/LoginForm';
import { EdLinkForm } from '../EdLinkForm';
import { PrivacyLink } from '../PrivacyLink';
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

/** Code TOTP demandé après le mot de passe : fenêtre PopUp d'EDP, comme le QCM École Directe. */
function TotpPopUp({
  onSubmit,
  onClose,
}: {
  onSubmit: (code: string) => Promise<string | undefined>;
  onClose: () => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <PanelModal className="A2F-login totp-login" onClose={onClose}>
      <h2>Authentification à deux facteurs</h2>
      <p className="explanation">
        Saisissez le code à 6 chiffres affiché par votre application d&apos;authentification.
      </p>
      <form
        id="totp-login-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          void onSubmit(code.trim()).then((err) => {
            setBusy(false);
            if (err) setError(err);
          });
        }}
      >
        <TextInput
          className="login-input"
          textType="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          enterKeyHint="go"
          pattern="[0-9]*"
          placeholder="Code à 6 chiffres"
          value={code}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)}
          isRequired={true}
          maxLength={6}
          autoFocus
        />
        {error && <p className="A2F-error-message">{error}</p>}
        <div className="A2F-buttons">
          <Button className="cancel-A2F" onClick={onClose}>
            Annuler
          </Button>
          <Button className="submit-A2F" buttonType="submit" state={busy ? 'submitting' : ''}>
            {busy ? 'Vérification...' : 'Valider'}
          </Button>
        </div>
      </form>
    </PanelModal>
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
      const res = await api.post<LoginResult>('/api/auth/login', { username, password });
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
          onClose={() => setChallenge(null)}
          onSubmit={async (code) => {
            try {
              await api.post('/api/auth/login/totp', { challengeId: challenge, code });
              setChallenge(null);
              setState('Connecté');
              await onDone();
              return undefined;
            } catch (err) {
              return errorMessage(err);
            }
          }}
        />
      )}
    </>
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
  const config = useAuthConfig();
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [method, setMethod] = useState<'password' | 'ecoledirecte'>('ecoledirecte');

  useEffect(() => {
    api
      .get<{ needsBootstrap: boolean }>('/api/auth/bootstrap')
      .then((r) => setNeedsSetup(r.needsBootstrap))
      .catch(() => setNeedsSetup(false));
  }, []);

  if (loading || !config) return <FullPageLoading />;
  if (user) return <Navigate to="/app" replace />;
  if (needsSetup) return <Navigate to="/setup" replace />;

  const done = async () => {
    await refresh();
    navigate('/app', { replace: true });
  };
  const urlError = params.get('error');

  return (
    <Login footer={<AuthFooter />}>
      {urlError && (
        <p className="panel-auth-alert" role="alert">
          {LOGIN_ERRORS[urlError] ?? 'Connexion impossible.'}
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
          <a className="button panel-google-button" href="/api/auth/google/login">
            <GoogleLogo className="panel-google-logo" />
            <span>Se connecter avec Google</span>
          </a>
        </>
      )}
      <p className="panel-login-consent">
        En vous connectant, vous acceptez la <PrivacyLink>politique de confidentialité</PrivacyLink>
        .
      </p>
    </Login>
  );
}
