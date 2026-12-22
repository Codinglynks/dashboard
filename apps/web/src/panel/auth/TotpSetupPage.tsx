/**
 * Porte de l'application pour un administrateur sans double authentification : il l'ajoute avant de continuer
 * (mise en page de la page de connexion d'EDP, comme l'acceptation de la politique de confidentialité). Un
 * compte sans mot de passe Panel (École Directe, Google) en crée d'abord un : le code y est rattaché.
 */
import type { ComponentType } from 'react';
import type { AccountInfo } from '@panel/shared';
import { api } from '../../api';
import { Button } from '../../edp/components';
import { useSession } from '../../session';
import VLogin from '../../vendor/edp/components/Login/Login';
import { PasswordForm, TotpPanel } from '../settings/SecurityForms';
import { PanelError, PanelLoading, useLoad } from '../ui';
import { AuthFooter } from './LoginPage';
import '../panel.css';
import './auth.css';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Login = VLogin as ComponentType<any>;

export function TotpSetupPage() {
  const { logout, refresh } = useSession();
  const account = useLoad(() => api.get<AccountInfo>('/api/account'));
  return (
    <Login
      title="Double authentification"
      info="Un compte administrateur doit être protégé par un code temporaire (TOTP)."
      footer={<AuthFooter />}
    >
      <div className="panel-totp-setup">
        {account.loading && !account.data ? (
          <PanelLoading />
        ) : account.error || !account.data ? (
          <PanelError error={account.error} onRetry={() => void account.reload()} />
        ) : account.data.hasPassword ? (
          <TotpPanel account={account.data} onDone={() => void refresh()} />
        ) : (
          <>
            <p className="panel-muted">
              Créez d’abord un mot de passe Panel : la double authentification y est rattachée. Vos
              autres méthodes de connexion ne changent pas.
            </p>
            <PasswordForm account={account.data} onDone={() => void account.reload()} />
          </>
        )}
      </div>
      <Button className="panel-auth-link-button" onClick={() => void logout()}>
        Se déconnecter
      </Button>
    </Login>
  );
}
