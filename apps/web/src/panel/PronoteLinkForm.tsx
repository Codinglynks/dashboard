/**
 * Rattachement (ou reconnexion) d'un compte Pronote, dans le style du formulaire de connexion d'EDP
 * (LoginForm) : mêmes champs, classes et états du bouton, avec l'adresse de l'espace Pronote en plus.
 * Un compte d'ENT n'a pas de mot de passe Pronote : il se rattache avec le QR code de l'application mobile.
 *
 * Le mot de passe est envoyé une seule fois au serveur, qui se connecte à Pronote : il n'est conservé ni
 * dans le navigateur ni sur le serveur (Pronote rend un jeton de reconnexion propre à Panel).
 */
import { useRef, useState } from 'react';
import { parsePronoteQr } from '@panel/shared';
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
import { readQrImage } from './qr';
import { submitButtonAvailableStates } from '../vendor/edp/components/Login/LoginForm';
import '../vendor/edp/components/Login/LoginForm.css';

const KINDS: Record<string, PronoteAccountKind> = {
  'pronote-student': 'student',
  'pronote-parent': 'parent',
};

const MODES = ['pronote-password', 'pronote-qr'];

export function PronoteLinkForm({
  onDone,
  id = 'login-form',
  url: initialUrl = '',
  kind: initialKind = null,
  identifiant: initialIdentifiant = '',
  qr: initialQr = false,
}: {
  onDone: () => void | Promise<void>;
  id?: string;
  /** Reconnexion : adresse, type de compte et identifiant déjà rattachés (seul le mot de passe manque). */
  url?: string;
  kind?: PronoteAccountKind | null;
  identifiant?: string | null;
  /** Compte déjà rattaché par QR code. */
  qr?: boolean;
}) {
  const [mode, setMode] = useState(initialQr ? 'pronote-qr' : 'pronote-password');
  const fileInput = useRef<HTMLInputElement>(null);
  const [qr, setQr] = useState('');
  const [pin, setPin] = useState('');
  const [url, setUrl] = useState(initialUrl);
  const [kind, setKind] = useState(initialKind === 'parent' ? 'pronote-parent' : 'pronote-student');
  const [identifiant, setIdentifiant] = useState(initialIdentifiant ?? '');
  const [password, setPassword] = useState('');
  const [state, setState] = useState('');
  const [error, setError] = useState('');

  const submit = async () => {
    if (mode === 'pronote-qr' && !qr) {
      setError('Choisissez d’abord l’image du QR code.');
      return;
    }
    setState('Connexion...');
    setError('');
    try {
      if (mode === 'pronote-qr') await api.post('/api/pronote/link/qr', { qr, pin });
      else
        await api.post('/api/pronote/link', {
          url,
          kind: KINDS[kind] ?? 'student',
          identifiant,
          password,
        });
      setState('Connecté');
      setPassword('');
      setQr('');
      setPin('');
      await onDone();
    } catch (err) {
      setState('Échec de la connexion');
      setError(errorMessage(err));
    }
  };

  const reset = () => {
    if (state === 'Échec de la connexion') setState('');
  };
  const readQr = async (file: File) => {
    reset();
    setError('');
    setQr('');
    const text = await readQrImage(file).catch(() => null);
    if (text && parsePronoteQr(text)) setQr(text);
    else
      setError(
        text
          ? 'Ce QR code n’est pas celui de l’application mobile Pronote (espace élève ou parent).'
          : 'Aucun QR code lisible dans cette image : cadrez-le de plus près.',
      );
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
      <div className="login-option">
        <SegmentedControl
          id="pronote-mode"
          segments={MODES}
          displayedSegments={['Identifiants', 'QR code']}
          selected={mode}
          fieldsetName="pronote-mode"
          onChange={(value: string) => {
            setMode(value);
            setError('');
            reset();
          }}
        />
      </div>
      {mode === 'pronote-qr' ? (
        <>
          <div className="login-option">
            <span className="login-hint">
              Dans Pronote, ouvert dans un navigateur, touchez l’icône QR code près de votre nom,
              choisissez un code à 4 chiffres, puis faites une capture d’écran ou une photo du QR
              code.
            </span>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              hidden
              aria-label="Choisir l’image du QR code"
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Vide le champ : choisir à nouveau le même fichier déclenche bien un changement.
                e.target.value = '';
                if (file) void readQr(file);
              }}
            />
            <Button buttonType="button" onClick={() => fileInput.current?.click()}>
              {qr ? 'Changer d’image' : 'Choisir l’image du QR code'}
            </Button>
            {qr && (
              <span className="login-hint" role="status">
                QR code Pronote reconnu.
              </span>
            )}
          </div>
          <TextInput
            className="login-input"
            textType="text"
            placeholder="Code à 4 chiffres"
            autoComplete="off"
            inputMode="numeric"
            enterKeyHint="go"
            value={pin}
            icon={<KeyIcon />}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setPin(e.target.value.replace(/\D/g, '').slice(0, 4));
              reset();
            }}
            isRequired={true}
            warningMessage="Veuillez entrer le code à 4 chiffres choisi dans Pronote"
          />
        </>
      ) : (
        <>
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
        </>
      )}
      <p className="error-message" role={error ? 'alert' : undefined}>
        {error}
      </p>
      {mode === 'pronote-qr' ? (
        <div className="login-option">
          <span className="login-hint">
            Le QR code n’est valable que quelques minutes et ne sert qu’une fois. Il est transmis à
            Pronote uniquement, jamais enregistré.
          </span>
        </div>
      ) : (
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
            connexion de votre espace. Vous passez par un ENT ? Choisissez « QR code ».
          </span>
        </div>
      )}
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
