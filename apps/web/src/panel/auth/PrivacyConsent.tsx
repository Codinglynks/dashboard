/**
 * Acceptation de la politique de confidentialité : case à cocher des formulaires de création de compte, et
 * page affichée aux comptes existants tant qu'ils n'ont pas accepté (mise en page de la page de connexion d'EDP).
 */
import { useState } from 'react';
import type { ComponentType } from 'react';
import { api, errorMessage } from '../../api';
import { useSession } from '../../session';
import { Button, CheckBox } from '../../edp/components';
import { PrivacyLink } from '../PrivacyLink';
import { AuthFooter, useAuthConfig } from './LoginPage';
import VLogin from '../../vendor/edp/components/Login/Login';
import './auth.css';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Login = VLogin as ComponentType<any>;

/** Case « J'ai lu et j'accepte la politique de confidentialité » (le lien s'ouvre dans un nouvel onglet). */
export function PrivacyCheckBox({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="panel-privacy-consent">
      <CheckBox
        id={id}
        checked={checked}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.checked)}
        label={
          <>
            J&apos;ai lu et j&apos;accepte la{' '}
            <PrivacyLink>politique de confidentialité</PrivacyLink>
          </>
        }
      />
    </div>
  );
}

/** Porte de l'application : bloque les comptes qui n'ont pas accepté la politique en vigueur. */
export function PrivacyConsentPage() {
  const { logout, updateUser } = useSession();
  const contact = useAuthConfig()?.contactEmail ?? null;
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const accept = async () => {
    if (!accepted || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/api/account/privacy/accept');
      updateUser({ privacyAccepted: true });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Login
      title="Politique de confidentialité"
      info="Pour continuer à utiliser Panel, vous devez accepter la politique de confidentialité."
      footer={<AuthFooter />}
    >
      <p className="panel-auth-info">
        La politique de confidentialité de Panel a été mise à jour. Elle explique quelles données
        sont traitées et comment les contrôler. Vous devez l&apos;accepter pour accéder à votre
        compte.
      </p>
      {contact && (
        <p className="panel-auth-hint">
          Une question ? Contactez l&apos;administrateur :{' '}
          <a href={`mailto:${contact}`}>{contact}</a>
        </p>
      )}
      <PrivacyCheckBox id="privacy-consent" checked={accepted} onChange={setAccepted} />
      <p className="error-message" role={error ? 'alert' : undefined}>
        {error}
      </p>
      <Button
        id="submit-login"
        buttonType="button"
        disabled={!accepted || busy}
        value={busy ? 'Enregistrement...' : 'Continuer'}
        onClick={accept}
      />
      <button type="button" className="panel-auth-link" onClick={() => void logout()}>
        Se déconnecter
      </button>
    </Login>
  );
}
