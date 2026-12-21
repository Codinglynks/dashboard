/**
 * Rattachement (ou reconnexion) d'un compte Pronote, dans le style du formulaire de connexion d'EDP
 * (LoginForm) : mêmes champs, classes et états du bouton, avec l'adresse de l'espace Pronote en plus.
 *
 * Le mot de passe est envoyé une seule fois au serveur, qui se connecte à Pronote : il n'est conservé ni
 * dans le navigateur ni sur le serveur (Pronote rend un jeton de reconnexion propre à Panel).
 */
import { useState } from 'react';
import type { PronoteAccountKind } from '@panel/shared';
import { api, errorMessage } from '../api';
import {
  AccountIcon,
  Button,
  KeyIcon,
  OpenInTab,
  SegmentedControl,
  TextInput,
} from '../edp/components';
import { submitButtonAvailableStates } from '../vendor/edp/components/Login/LoginForm';
import '../vendor/edp/components/Login/LoginForm.css';

const KINDS: Record<string, PronoteAccountKind> = {
  'pronote-student': 'student',
  'pronote-parent': 'parent',
};

export function PronoteLinkForm({
  onDone,
  id = 'login-form',
  url: initialUrl = '',
  kind: initialKind = null,
  identifiant: initialIdentifiant = '',
}: {
  onDone: () => void | Promise<void>;
  id?: string;
  /** Reconnexion : adresse, type de compte et identifiant déjà rattachés (seul le mot de passe manque). */
  url?: string;
  kind?: PronoteAccountKind | null;
  identifiant?: string | null;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [kind, setKind] = useState(initialKind === 'parent' ? 'pronote-parent' : 'pronote-student');
  const [identifiant, setIdentifiant] = useState(initialIdentifiant ?? '');
  const [password, setPassword] = useState('');
  const [state, setState] = useState('');
  const [error, setError] = useState('');

  const submit = async () => {
    setState('Connexion...');
    setError('');
    try {
      await api.post('/api/pronote/link', {
        url,
        kind: KINDS[kind] ?? 'student',
        identifiant,
        password,
      });
      setState('Connecté');
      setPassword('');
      await onDone();
    } catch (err) {
      setState('Échec de la connexion');
      setError(errorMessage(err));
    }
  };

  const reset = () => {
    if (state === 'Échec de la connexion') setState('');
  };
  const submitText = state || 'Rattacher Pronote';

  return (
    <form
      id={id}
      onSubmit={(event) => {
        event.preventDefault();
        if (state === 'Connecté' || state === 'Connexion...') return;
        void submit();
      }}
    >
      <TextInput
        className="login-input"
        textType="text"
        placeholder="Adresse de l’espace Pronote"
        autoComplete="url"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
        value={url}
        icon={<OpenInTab />}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          setUrl(e.target.value);
          reset();
        }}
        isRequired={true}
        warningMessage="Veuillez entrer l’adresse de votre espace Pronote"
      />
      <TextInput
        className="login-input"
        textType="text"
        placeholder="Identifiant Pronote"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
        value={identifiant}
        icon={<AccountIcon />}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          setIdentifiant(e.target.value);
          reset();
        }}
        isRequired={true}
        warningMessage="Veuillez entrer votre identifiant"
      />
      <TextInput
        className="login-input"
        textType="password"
        placeholder="Mot de passe Pronote"
        autoComplete="current-password"
        enterKeyHint="go"
        value={password}
        icon={<KeyIcon />}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          setPassword(e.target.value);
          reset();
        }}
        isRequired={true}
        warningMessage="Veuillez entrer votre mot de passe"
      />
      <p className="error-message" role={error ? 'alert' : undefined}>
        {error}
      </p>
      <div className="login-option">
        <SegmentedControl
          id="pronote-kind"
          segments={Object.keys(KINDS)}
          displayedSegments={['Élève', 'Parent']}
          selected={kind}
          fieldsetName="pronote-kind"
          onChange={(value: string) => setKind(value)}
        />
        <span className="login-hint">
          Transmis à Pronote uniquement, jamais enregistré. L’adresse est celle de la page de
          connexion de votre espace (identifiants Pronote, pas ceux de l’ENT).
        </span>
      </div>
      <Button
        id="submit-login"
        state={
          submitButtonAvailableStates[submitText as keyof typeof submitButtonAvailableStates] ?? ''
        }
        buttonType="submit"
        value={submitText}
      />
    </form>
  );
}
