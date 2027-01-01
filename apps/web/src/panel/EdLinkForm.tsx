/**
 * Connexion, rattachement ou création de compte (invitation) École Directe dans le style d'EDP :
 * formulaire LoginForm d'EDP, puis fenêtre A2FLogin d'EDP pour le QCM de double authentification.
 *
 * Tout passe par notre backend : le mot de passe reste en mémoire le temps de la saisie, il est renvoyé
 * avec la réponse au QCM. Il n'est jamais enregistré dans le navigateur ; côté serveur, seulement si la case
 * « Enregistrer le mot de passe » du rattachement est cochée (opt-in, après l'avertissement), pour la
 * reconnexion automatique.
 */
import { useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import type { LoginResult } from '@panel/shared';
import { api, ApiError, errorMessage } from '../api';
import { Button, CheckBox } from '../edp/components';
import { PanelModal } from './ui';
import VLoginForm from '../vendor/edp/components/Login/LoginForm';
import VA2FLogin from '../vendor/edp/components/Login/A2FLogin';
import { PrivacyCheckBox } from './auth/PrivacyConsent';
import { TotpPopUp } from './auth/TotpPopUp';
import { turnstileHeaders } from './auth/turnstile';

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

/** Avertissement affiché avant d'enregistrer le mot de passe (même fenêtre que « Supprimer la tâche »). */
function SavePasswordWarning({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <PanelModal className="panel-save-password-pop-up" onClose={onCancel}>
      <h2>Enregistrer le mot de passe</h2>
      <p>
        Votre mot de passe École Directe sera conservé, chiffré, sur le serveur de Panel, pour vous
        reconnecter automatiquement quand la session expire. L’administrateur ne le consulte pas et
        n’y accède pas : il est seulement enregistré.
      </p>
      <ul className="panel-save-password-warning">
        <li>
          Toute personne ayant accès au serveur et à sa clé de chiffrement (l’administrateur de
          cette instance, ou un attaquant en cas de fuite) pourrait le lire et se connecter à votre
          compte École Directe : notes, messagerie, documents.
        </li>
        <li>Si vous utilisez ce mot de passe ailleurs, ces comptes seraient aussi exposés.</li>
        <li>Panel se connectera à École Directe en votre nom, sans vous le redemander.</li>
      </ul>
      <p>
        Vous pouvez l’oublier à tout moment dans Paramètres, École Directe. Il est aussi effacé si
        École Directe le refuse.
      </p>
      <div className="panel-pop-up-buttons">
        <Button onClick={onCancel}>Annuler</Button>
        <Button className="panel-danger-button" onClick={onConfirm}>
          Enregistrer
        </Button>
      </div>
    </PanelModal>
  );
}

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
  passwordSaved = false,
}: {
  mode: 'login' | 'link' | 'register';
  onDone: () => void | Promise<void>;
  id?: string;
  /** Lien d'invitation, pour la création de compte. */
  invitationToken?: string;
  /** Rattachement : le mot de passe est déjà enregistré (case cochée au départ). */
  passwordSaved?: boolean;
}) {
  const [loginPath, mfaPath] = PATHS[mode];
  const [identifiant, setIdentifiant] = useState('');
  const [password, setPassword] = useState('');
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [rememberPassword, setRememberPassword] = useState(passwordSaved);
  const [warning, setWarning] = useState(false);
  const [state, setState] = useState('');
  const [error, setError] = useState<ReactNode>('');
  const [qcm, setQcm] = useState<Qcm | null>(null);
  const [totp, setTotp] = useState<string | null>(null);

  const succeed = async () => {
    setState('Connecté');
    setPassword('');
    await onDone();
  };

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
    if (res.status === 'totp_required') {
      setTotp(res.challengeId);
      setState('');
      return;
    }
    await succeed();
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
          : mode === 'link'
            ? { identifiant, password, rememberPassword }
            : { identifiant, password };
      const headers = mode === 'link' ? {} : await turnstileHeaders();
      await finish(await api.post<LoginResult>(loginPath, body, headers));
    } catch (err) {
      setState('Échec de la connexion');
      setError(
        err instanceof ApiError && err.code === 'invalid_credentials' ? (
          <>
            {errorMessage(err)}. Vérifiez votre identifiant et votre mot de passe.
            <br />
            Vérifiez aussi si vous n’avez pas reçu un e-mail d’École Directe : il bloque parfois la
            connexion.
          </>
        ) : (
          errorMessage(err)
        ),
      );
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
        ...(mode === 'link' ? { rememberPassword } : {}),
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
        {mode === 'link' && (
          <CheckBox
            id="ed-save-password"
            label="Enregistrer le mot de passe"
            checked={rememberPassword}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              if (e.target.checked) setWarning(true);
              else setRememberPassword(false);
            }}
          />
        )}
        <span className="login-hint">
          {mode === 'link' && rememberPassword
            ? 'Transmis à École Directe et enregistré, chiffré, sur le serveur de Panel.'
            : 'Transmis à École Directe, jamais enregistré.'}
        </span>
        <span className="login-hint">
          École Directe peut vous envoyer un e-mail pour autoriser cette connexion : il faudra
          sûrement l’accepter («&nbsp;Autoriser&nbsp;la&nbsp;connexion&nbsp;»), puis vous
          reconnecter.
        </span>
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
      {warning && (
        <SavePasswordWarning
          onCancel={() => setWarning(false)}
          onConfirm={() => {
            setRememberPassword(true);
            setWarning(false);
          }}
        />
      )}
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
      {totp && (
        <TotpPopUp
          challengeId={totp}
          onClose={() => setTotp(null)}
          onDone={async () => {
            setTotp(null);
            await succeed();
          }}
        />
      )}
    </>
  );
}
