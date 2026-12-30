import { useEffect, useState } from 'react';
import type { InputHTMLAttributes } from 'react';
import { api, errorMessage, onReauthRequired } from '../../api';
import { Button, TextInput } from '../../edp/components';
import { PanelModal } from '../ui';
import './auth.css';

/** Fenêtre à un champ : fenêtre PopUp d'EDP, comme le QCM École Directe. L'erreur de `onSubmit` y est affichée. */
function LoginStepPopUp({
  title,
  explanation,
  input,
  onSubmit,
  onUseDevice,
  onClose,
}: {
  title: string;
  explanation: string;
  input: InputHTMLAttributes<HTMLInputElement> & { textType: 'text' | 'password' };
  onSubmit: (value: string) => Promise<void>;
  onUseDevice?: () => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <PanelModal className="A2F-login totp-login" onClose={onClose}>
      <h2>{title}</h2>
      <p className="explanation">{explanation}</p>
      <form
        id="totp-login-form"
        onSubmit={(e) => {
          e.preventDefault();
          // Rendue par un portail : l'envoi remonterait au formulaire qui a ouvert la fenêtre.
          e.stopPropagation();
          if (busy) return;
          void run(() => onSubmit(value));
        }}
      >
        <TextInput
          className="login-input"
          enterKeyHint="go"
          value={value}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value)}
          isRequired={true}
          autoFocus
          {...input}
        />
        {onUseDevice && (
          <Button
            className="totp-login-device"
            onClick={() => {
              if (!busy) void run(onUseDevice);
            }}
          >
            Utiliser cet appareil
          </Button>
        )}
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

/** Fenêtre du code TOTP. */
export function TotpCodePopUp({
  explanation = "Saisissez le code à 6 chiffres affiché par votre application d'authentification.",
  onSubmit,
  onUseDevice,
  onClose,
}: {
  explanation?: string;
  onSubmit: (code: string) => Promise<void>;
  /** Appareil de confiance : l'empreinte ou le code du téléphone, à la place du code TOTP. */
  onUseDevice?: () => Promise<void>;
  onClose: () => void;
}) {
  return (
    <LoginStepPopUp
      title="Authentification à deux facteurs"
      explanation={explanation}
      input={{
        textType: 'text',
        inputMode: 'numeric',
        autoComplete: 'one-time-code',
        pattern: '[0-9]*',
        placeholder: 'Code à 6 chiffres',
        maxLength: 6,
      }}
      onSubmit={(code) => onSubmit(code.trim())}
      onUseDevice={onUseDevice}
      onClose={onClose}
    />
  );
}

/** Mot de passe redemandé avant une action sensible (réponse `password_confirmation_required` de l'API) : voir api.ts. */
export function ReauthPopUp() {
  const [request, setRequest] = useState<{ resolve: (confirmed: boolean) => void } | null>(null);

  useEffect(() => {
    onReauthRequired(
      () =>
        new Promise<boolean>((resolve) => {
          setRequest((previous) => {
            previous?.resolve(false);
            return { resolve };
          });
        }),
    );
    return () => onReauthRequired(null);
  }, []);

  if (!request) return null;
  const settle = (confirmed: boolean) => {
    request.resolve(confirmed);
    setRequest(null);
  };
  return (
    <LoginStepPopUp
      title="Confirmation du mot de passe"
      explanation="Cette action concerne la sécurité de votre compte : saisissez votre mot de passe Panel pour continuer."
      input={{
        textType: 'password',
        autoComplete: 'current-password',
        placeholder: 'Mot de passe',
      }}
      onSubmit={async (password) => {
        await api.post('/api/account/reauth', { password });
        settle(true);
      }}
      onClose={() => settle(false)}
    />
  );
}

/** Code TOTP demandé à la connexion, après la première étape. */
export function TotpPopUp({
  challengeId,
  onDone,
  onClose,
}: {
  challengeId: string;
  onDone: () => void | Promise<void>;
  onClose: () => void;
}) {
  return (
    <TotpCodePopUp
      onClose={onClose}
      onSubmit={async (code) => {
        await api.post('/api/auth/login/totp', { challengeId, code });
        await onDone();
      }}
    />
  );
}
