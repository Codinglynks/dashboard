import { useState } from 'react';
import { api, errorMessage } from '../../api';
import { Button, TextInput } from '../../edp/components';
import { PanelModal } from '../ui';
import './auth.css';

/** Code TOTP demandé après la première étape : fenêtre PopUp d'EDP, comme le QCM École Directe. */
export function TotpPopUp({
  challengeId,
  onDone,
  onClose,
}: {
  challengeId: string;
  onDone: () => void | Promise<void>;
  onClose: () => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setBusy(true);
    try {
      await api.post('/api/auth/login/totp', { challengeId, code: code.trim() });
      await onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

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
          void submit();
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
