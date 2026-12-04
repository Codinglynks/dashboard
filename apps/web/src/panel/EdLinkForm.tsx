/**
 * Connexion, rattachement ou création de compte (invitation) École Directe dans le style d'EDP :
 * formulaire LoginForm d'EDP, puis fenêtre A2FLogin d'EDP pour le QCM de double authentification.
 *
 * Tout passe par notre backend : le mot de passe reste en mémoire le temps de la saisie, il est renvoyé
 * avec la réponse au QCM et n'est jamais enregistré (ni côté serveur, ni dans le navigateur).
 */
import { useState } from 'react';
import type { ComponentType } from 'react';
import type { LoginResult } from '@panel/shared';
import { api, errorMessage } from '../api';
import VLoginForm from '../vendor/edp/components/Login/LoginForm';
import VA2FLogin from '../vendor/edp/components/Login/A2FLogin';
import { PrivacyCheckBox } from './auth/PrivacyConsent';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const LoginForm = VLoginForm as ComponentType<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const A2FLogin = VA2FLogin as ComponentType<any>;

interface Qcm {
  challengeId: string;
  question: string;
  propositions: string[];
}

const PATHS = {
  login: ['/api/auth/ecoledirecte/login', '/api/auth/ecoledirecte/mfa'],
  link: ['/api/ecoledirecte/link', '/api/ecoledirecte/link/mfa'],
  register: ['/api/auth/ecoledirecte/register', '/api/auth/ecoledirecte/register/mfa'],
} as const;

const SUBMIT_LABELS = {
  login: 'Se connecter',
  link: 'Rattacher École Directe',
  register: 'Créer mon compte',
} as const;

export function EdLinkForm({
  mode,
  onDone,
  id,
  invitationToken,
}: {
  mode: 'login' | 'link' | 'register';
  onDone: () => void | Promise<void>;
  id?: string;
  /** Lien d'invitation, pour la création de compte. */
  invitationToken?: string;
}) {
  const [loginPath, mfaPath] = PATHS[mode];
  const [identifiant, setIdentifiant] = useState('');
  const [password, setPassword] = useState('');
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [state, setState] = useState('');
  const [error, setError] = useState('');
  const [qcm, setQcm] = useState<Qcm | null>(null);

  const finish = async (res: LoginResult) => {
    if (res.status === 'ecoledirecte_mfa') {
      setQcm({
        challengeId: res.challengeId,
        question: res.question,
        propositions: res.propositions,
      });
      setState('');
      return;
    }
    setState('Connecté');
    setPassword('');
    await onDone();
  };

  const submit = async () => {
    if (mode === 'register' && !acceptPrivacy) {
      setState('Échec de la connexion');
      setError('Vous devez accepter la politique de confidentialité');
      return;
    }
    setState('Connexion...');
    setError('');
    try {
      const body =
        mode === 'register'
          ? { identifiant, password, token: invitationToken, acceptPrivacy }
          : { identifiant, password };
      await finish(await api.post<LoginResult>(loginPath, body));
    } catch (err) {
      setState('Échec de la connexion');
      setError(errorMessage(err));
    }
  };

  /** Une seule tentative par QCM (une mauvaise réponse peut verrouiller le compte École Directe). */
  const answer = async (choice: number): Promise<string | undefined> => {
    if (!qcm) return undefined;
    try {
      const res = await api.post<LoginResult>(mfaPath, {
        challengeId: qcm.challengeId,
        choice,
        password,
      });
      setQcm(null);
      await finish(res);
      return undefined;
    } catch (err) {
      setQcm(null);
      setState('Échec de la connexion');
      setError(
        `${errorMessage(err)}. Recommencez la connexion pour obtenir une nouvelle question.`,
      );
      return errorMessage(err);
    }
  };

  return (
    <>
      <LoginForm
        id={id ?? `ed-${mode}-form`}
        username={identifiant}
        password={password}
        onUsernameChange={setIdentifiant}
        onPasswordChange={(v: string) => {
          setPassword(v);
          if (state === 'Échec de la connexion') setState('');
        }}
        onSubmit={() => void submit()}
        submitButtonText={state || SUBMIT_LABELS[mode]}
        errorMessage={error}
        usernamePlaceholder="Identifiant École Directe"
        passwordPlaceholder="Mot de passe École Directe"
      >
        <span className="login-hint">Transmis à École Directe uniquement, jamais enregistré.</span>
        {mode === 'register' && (
          <PrivacyCheckBox
            id="ed-register-privacy"
            checked={acceptPrivacy}
            onChange={(checked) => {
              setAcceptPrivacy(checked);
              if (checked && state === 'Échec de la connexion') {
                setState('');
                setError('');
              }
            }}
          />
        )}
      </LoginForm>
      {qcm && (
        <A2FLogin
          question={qcm.question}
          propositions={qcm.propositions}
          onAnswer={answer}
          onClose={() => {
            setQcm(null);
            setState('');
          }}
        />
      )}
    </>
  );
}
