/**
 * Pages Invitation (création de compte / nouveau mot de passe) et Première installation, dans la mise en
 * page de la page de connexion d'EDP (logo, boîte centrale, champs TextInput et bouton d'EDP).
 */
import { useEffect, useState } from 'react';
import type { ComponentType, FormEvent, ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import type { InvitationInfo } from '@panel/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../session';
import {
  AccountIcon,
  Button,
  CheckBox,
  KeyIcon,
  SegmentedControl,
  TextInput,
} from '../../edp/components';
import VLogin from '../../vendor/edp/components/Login/Login';
import { PROVIDER_LABEL } from '../../format';
import { EdLinkForm } from '../EdLinkForm';
import { AuthFooter, FullPageLoading, useAuthConfig } from './LoginPage';
import { PrivacyCheckBox } from './PrivacyConsent';
import { turnstileHeaders, useTurnstile } from './turnstile';
import './auth.css';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Login = VLogin as ComponentType<any>;

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'password';
  autoComplete?: string;
  icon?: ReactNode;
  hint?: string;
}

/** Clavier mobile adapté : identifiant sans majuscule ni correction, touche « Suivant » / « OK » selon le champ. */
function fieldKeyboard(type: string, autoComplete?: string) {
  const isLogin = autoComplete === 'username' || type === 'email' || type === 'password';
  return {
    enterKeyHint: type === 'password' ? ('go' as const) : ('next' as const),
    ...(isLogin ? { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false } : {}),
    ...(type === 'email' ? { inputMode: 'email' as const } : {}),
  };
}

/** Champ texte d'EDP avec un libellé accessible (placeholder = libellé, comme le login d'EDP). */
function Field({ label, value, onChange, type = 'text', autoComplete, icon, hint }: FieldProps) {
  return (
    <label className="panel-auth-field">
      <span className="panel-visually-hidden">{label}</span>
      <TextInput
        className="login-input"
        textType={type}
        placeholder={label}
        autoComplete={autoComplete}
        {...fieldKeyboard(type, autoComplete)}
        value={value}
        icon={icon}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
        isRequired={true}
        warningMessage={`Veuillez renseigner : ${label.toLowerCase()}`}
      />
      {hint && <span className="panel-auth-hint">{hint}</span>}
    </label>
  );
}

function useSubmit() {
  const [state, setState] = useState('');
  const [error, setError] = useState('');
  const submit = (run: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault();
    if (state === 'Connexion...') return;
    setState('Connexion...');
    setError('');
    try {
      await run();
      setState('Connecté');
    } catch (err) {
      setState('Échec de la connexion');
      setError(errorMessage(err));
    }
  };
  return { state, error, submit };
}

const BUTTON_STATES: Record<string, string> = {
  'Connexion...': 'submitting',
  Connecté: 'submitted',
  'Échec de la connexion': 'invalid',
};

function Submit({ state, label, disabled }: { state: string; label: string; disabled?: boolean }) {
  return (
    <Button
      id="submit-login"
      buttonType="submit"
      disabled={disabled}
      state={BUTTON_STATES[state] ?? ''}
      value={
        state === 'Connexion...'
          ? 'Enregistrement...'
          : state === 'Échec de la connexion'
            ? 'Échec'
            : label
      }
    />
  );
}

export function InvitePage() {
  const { token = '' } = useParams();
  const { refresh } = useSession();
  const navigate = useNavigate();
  const [info, setInfo] = useState<InvitationInfo | null | undefined>(undefined);
  const [form, setForm] = useState({ displayName: '', username: '', password: '' });
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [unlink, setUnlink] = useState<string[]>([]);
  const [finished, setFinished] = useState(false);
  const [method, setMethod] = useState<'ecoledirecte' | 'password'>('ecoledirecte');
  const config = useAuthConfig();
  useTurnstile(config?.turnstileSiteKey);
  const { state, error, submit } = useSubmit();

  useEffect(() => {
    api
      .get<InvitationInfo>(`/api/auth/invitation/${encodeURIComponent(token)}`)
      .then(setInfo)
      .catch(() => setInfo(null));
  }, [token]);

  if (info === undefined || !config) return <FullPageLoading />;
  if (info === null) {
    return (
      <Login
        title="Lien invalide"
        info="Les liens d'invitation sont à usage unique et expirent."
        footer={<AuthFooter />}
      >
        <p className="panel-auth-alert" role="alert">
          Ce lien est invalide, expiré ou déjà utilisé.
        </p>
        <Link className="button panel-auth-link-button" to="/login">
          Retour à la connexion
        </Link>
      </Login>
    );
  }
  const reset = info.kind === 'reset';
  if (finished) {
    return (
      <Login
        title="Mot de passe modifié"
        info="Vous pouvez maintenant vous connecter."
        footer={<AuthFooter />}
      >
        <p className="panel-auth-success" role="status">
          Mot de passe modifié. Vous pouvez vous connecter.
        </p>
        <Link className="button panel-auth-link-button" to="/login">
          Se connecter
        </Link>
      </Login>
    );
  }
  const set = (k: keyof typeof form) => (v: string) => setForm({ ...form, [k]: v });
  // Création de compte : École Directe d'abord (pas d'identifiant de plus à retenir), si le relais est configuré.
  const withEd = !reset && config.edServerEnabled;
  const useEd = withEd && method === 'ecoledirecte';

  return (
    <Login
      title={reset ? 'Nouveau mot de passe' : 'Créer votre compte'}
      info={
        reset
          ? 'Choisissez un nouveau mot de passe (8 caractères minimum).'
          : useEd
            ? 'Connectez-vous avec École Directe : votre compte est créé et rattaché en une étape.'
            : 'Vous pourrez ensuite rattacher Google et École Directe dans les paramètres.'
      }
      footer={<AuthFooter />}
    >
      {withEd && (
        <SegmentedControl
          id="register-method"
          className="panel-login-method"
          segments={['ecoledirecte', 'password']}
          displayedSegments={['École Directe', 'Compte Panel']}
          selected={method}
          fieldsetName="register-method"
          onChange={(value: 'ecoledirecte' | 'password') => setMethod(value)}
        />
      )}
      {useEd ? (
        <EdLinkForm
          mode="register"
          id="login-form"
          invitationToken={token}
          onDone={async () => {
            await refresh();
            navigate('/app', { replace: true });
          }}
        />
      ) : (
        <form
          id="login-form"
          className="panel-auth-form"
          onSubmit={submit(async () => {
            if (reset) {
              await api.post(
                '/api/auth/reset-password',
                {
                  token,
                  password: form.password,
                  unlink,
                  ...(info.needsUsername ? { username: form.username } : {}),
                },
                await turnstileHeaders(),
              );
              setFinished(true);
            } else {
              await api.post(
                '/api/auth/register',
                { token, ...form, acceptPrivacy },
                await turnstileHeaders(),
              );
              await refresh();
              // L'assistant de première connexion s'ouvre de lui-même (compte neuf en cours) : on passe par /app.
              navigate('/app', { replace: true });
            }
          })}
        >
          {!reset && (
            <Field
              label="Nom affiché"
              value={form.displayName}
              onChange={set('displayName')}
              icon={<AccountIcon />}
            />
          )}
          {(!reset || info.needsUsername) && (
            <Field
              label="Nom d'utilisateur"
              value={form.username}
              onChange={set('username')}
              autoComplete="username"
              icon={<AccountIcon />}
            />
          )}
          <Field
            label="Mot de passe"
            type="password"
            value={form.password}
            onChange={set('password')}
            autoComplete="new-password"
            icon={<KeyIcon />}
            hint="8 caractères minimum."
          />
          {info.identities.length > 0 && (
            <fieldset className="panel-auth-identities">
              <legend className="panel-auth-hint">
                Autres méthodes de connexion à ce compte : décochez celles que vous ne reconnaissez
                pas.
              </legend>
              {info.identities.map((i) => (
                <CheckBox
                  key={i.id}
                  id={`keep-${i.id}`}
                  checked={!unlink.includes(i.id)}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setUnlink(
                      e.target.checked ? unlink.filter((id) => id !== i.id) : [...unlink, i.id],
                    )
                  }
                  label={[PROVIDER_LABEL[i.provider], i.label].filter(Boolean).join(' · ')}
                />
              ))}
            </fieldset>
          )}
          {!reset && (
            <PrivacyCheckBox
              id="register-privacy"
              checked={acceptPrivacy}
              onChange={setAcceptPrivacy}
            />
          )}
          <p className="error-message" role={error ? 'alert' : undefined}>
            {error}
          </p>
          <Submit
            state={state}
            label={reset ? 'Enregistrer' : 'Créer mon compte'}
            disabled={!reset && !acceptPrivacy}
          />
        </form>
      )}
    </Login>
  );
}

export function SetupPage() {
  const { user, refresh } = useSession();
  const navigate = useNavigate();
  const [needs, setNeeds] = useState<boolean | null>(null);
  const [form, setForm] = useState({ code: '', displayName: '', username: '', password: '' });
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const { state, error, submit } = useSubmit();

  useEffect(() => {
    api
      .get<{ needsBootstrap: boolean }>('/api/auth/bootstrap')
      .then((r) => setNeeds(r.needsBootstrap))
      .catch(() => setNeeds(false));
  }, []);

  if (user) return <Navigate to="/app" replace />;
  if (needs === null) return <FullPageLoading />;
  if (!needs) {
    return (
      <Login
        title="Déjà installé"
        info="Le premier compte administrateur existe déjà."
        footer={<AuthFooter />}
      >
        <p className="panel-auth-success" role="status">
          L&apos;instance est déjà initialisée.
        </p>
        <Link className="button panel-auth-link-button" to="/login">
          Aller à la connexion
        </Link>
      </Login>
    );
  }
  const set = (k: keyof typeof form) => (v: string) => setForm({ ...form, [k]: v });

  return (
    <Login
      title="Première installation"
      info="Le code d'accès a été généré aléatoirement et écrit dans les logs du Worker API (wrangler tail, ligne « [BOOTSTRAP] »)."
      footer={<AuthFooter>Ce compte sera administrateur.</AuthFooter>}
    >
      <p className="panel-auth-info">
        Le code d&apos;accès est écrit dans les <strong>logs du Worker API</strong> (
        <code>wrangler tail</code> ou Cloudflare → Workers → panel-api → Logs, ligne « [BOOTSTRAP]
        »).
      </p>
      <form
        id="login-form"
        className="panel-auth-form"
        onSubmit={submit(async () => {
          await api.post('/api/auth/bootstrap', { ...form, acceptPrivacy });
          await refresh();
          navigate('/app', { replace: true });
        })}
      >
        <Field
          label="Code d'accès (logs)"
          value={form.code}
          onChange={set('code')}
          icon={<KeyIcon />}
        />
        <Field
          label="Nom affiché"
          value={form.displayName}
          onChange={set('displayName')}
          icon={<AccountIcon />}
        />
        <Field
          label="Nom d'utilisateur"
          value={form.username}
          onChange={set('username')}
          autoComplete="username"
          icon={<AccountIcon />}
        />
        <Field
          label="Mot de passe"
          type="password"
          value={form.password}
          onChange={set('password')}
          autoComplete="new-password"
          icon={<KeyIcon />}
          hint="8 caractères minimum."
        />
        <PrivacyCheckBox id="setup-privacy" checked={acceptPrivacy} onChange={setAcceptPrivacy} />
        <p className="error-message" role={error ? 'alert' : undefined}>
          {error}
        </p>
        <Submit state={state} label="Créer le compte administrateur" disabled={!acceptPrivacy} />
      </form>
    </Login>
  );
}
