/**
 * Connexion / rattachement École Directe dans le style d'EDP : formulaire LoginForm d'EDP, puis
 * fenêtre A2FLogin d'EDP pour le QCM de double authentification.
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const LoginForm = VLoginForm as ComponentType<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const A2FLogin = VA2FLogin as ComponentType<any>;

interface Qcm {
  challengeId: string;
  question: string;
  propositions: string[];
}

export function EdLinkForm({
  mode,
  onDone,
  id,
}: {
  mode: 'login' | 'link';
  onDone: () => void | Promise<void>;
  id?: string;
}) {
  const base = mode === 'login' ? '/api/auth/ecoledirecte' : '/api/ecoledirecte';
  const loginPath = mode === 'login' ? `${base}/login` : `${base}/link`;
  const mfaPath = mode === 'login' ? `${base}/mfa` : `${base}/link/mfa`;
  const [identifiant, setIdentifiant] = useState('');
  const [password, setPassword] = useState('');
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
    setState('Connexion...');
    setError('');
    try {
      await finish(await api.post<LoginResult>(loginPath, { identifiant, password }));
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
        submitButtonText={state || (mode === 'login' ? 'Se connecter' : 'Rattacher École Directe')}
        errorMessage={error}
        usernamePlaceholder="Identifiant École Directe"
        passwordPlaceholder="Mot de passe École Directe"
      >
        <span className="login-hint">Transmis à École Directe uniquement, jamais enregistré.</span>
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
