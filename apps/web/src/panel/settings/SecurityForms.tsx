/**
 * Formulaires de sécurité du compte (mot de passe, double authentification TOTP), communs aux Paramètres et à
 * l'écran qui impose la double authentification aux administrateurs (panel/auth/TotpSetupPage.tsx).
 */
import { useState } from 'react';
import type { AccountInfo } from '@panel/shared';
import { api } from '../../api';
import { Button, CheckBox, TextInput } from '../../edp/components';
import { useSession } from '../../session';
import { TotpCodePopUp } from '../auth/TotpPopUp';
import { useAction } from '../ui';

export function Message({ error, ok }: { error?: string | null; ok?: string | null }) {
  if (error) return <p className="panel-form-error">{error}</p>;
  if (ok)
    return (
      <p className="panel-form-ok" role="status">
        {ok}
      </p>
    );
  return null;
}

export function PasswordForm({ account, onDone }: { account: AccountInfo; onDone: () => void }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', username: '' });
  const [ok, setOk] = useState<string | null>(null);
  const action = useAction();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });
  return (
    <form
      className="panel-form panel-settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          await api.post('/api/account/password', {
            ...(account.hasPassword
              ? { currentPassword: form.currentPassword }
              : { username: form.username }),
            newPassword: form.newPassword,
          });
          setForm({ currentPassword: '', newPassword: '', username: '' });
          setOk(account.hasPassword ? 'Mot de passe modifié.' : 'Mot de passe créé.');
          onDone();
        });
      }}
    >
      {account.hasPassword ? (
        <label className="panel-field">
          <span>Mot de passe actuel</span>
          <TextInput
            textType="password"
            autoComplete="current-password"
            enterKeyHint="next"
            value={form.currentPassword}
            onChange={set('currentPassword')}
            isRequired={true}
          />
        </label>
      ) : (
        <label className="panel-field">
          <span>Nom d’utilisateur</span>
          <TextInput
            textType="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            value={form.username}
            onChange={set('username')}
            isRequired={true}
          />
        </label>
      )}
      <label className="panel-field">
        <span>
          {account.hasPassword ? 'Nouveau mot de passe' : 'Mot de passe'} (8 caractères minimum)
        </span>
        <TextInput
          textType="password"
          autoComplete="new-password"
          enterKeyHint="go"
          value={form.newPassword}
          onChange={set('newPassword')}
          isRequired={true}
        />
      </label>
      <Message error={action.error} ok={ok} />
      <div>
        <Button buttonType="submit" state={action.busy ? 'submitting' : ''}>
          {account.hasPassword ? 'Changer le mot de passe' : 'Créer un mot de passe'}
        </Button>
      </div>
    </form>
  );
}

/** Comptes admin : la double authentification est obligatoire, seule la demande à la connexion est facultative. */
function TotpLoginSetting({ account, onDone }: { account: AccountInfo; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const action = useAction();
  return (
    <div className="panel-form panel-settings-form">
      <p className="panel-form-ok">La double authentification (TOTP) est active.</p>
      <CheckBox
        id="totp-login-required"
        label="Demander le code à la connexion"
        checked={account.totpLoginRequired}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          if (!e.target.checked) setAsking(true);
          else if (!action.busy) {
            void action.run(async () => {
              await api.patch('/api/account/totp/login', { required: true });
              onDone();
            });
          }
        }}
      />
      <p className="panel-muted">
        Le panel Admin demande toujours le code ou un appareil de confiance, même si cette case est
        décochée.
      </p>
      <Message error={action.error} />
      {asking && (
        <TotpCodePopUp
          explanation="Saisissez un code pour ne plus le demander à la connexion, quelle que soit la méthode."
          onClose={() => setAsking(false)}
          onSubmit={async (code) => {
            await api.patch('/api/account/totp/login', { required: false, code });
            setAsking(false);
            onDone();
          }}
        />
      )}
    </div>
  );
}

export function TotpPanel({ account, onDone }: { account: AccountInfo; onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();
  const { updateUser } = useSession();
  const isAdmin = account.user.role === 'admin';

  if (!account.hasPassword) {
    return (
      <p className="panel-muted">
        Créez d’abord un mot de passe pour activer la double authentification.
      </p>
    );
  }
  if (account.totpEnabled) {
    const form = (
      <form
        className="panel-form panel-settings-form"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            await api.post('/api/account/totp/disable', { password, code });
            setPassword('');
            setCode('');
            // Un administrateur doit aussitôt en ajouter une nouvelle : l'écran d'ajout remplace l'application.
            if (isAdmin)
              updateUser({
                totpSetupRequired: true,
                adminUnlockSeconds: 0,
                hasTrustedDevice: false,
              });
            else onDone();
          });
        }}
      >
        {isAdmin ? (
          <p className="panel-muted">
            Nouveau téléphone ou nouvelle application&nbsp;? Confirmez avec votre mot de passe et un
            code actuel : vous ajouterez la nouvelle application juste après. Vos appareils de
            confiance seront retirés.
          </p>
        ) : (
          <p className="panel-form-ok">La double authentification (TOTP) est active.</p>
        )}
        <label className="panel-field">
          <span>Mot de passe</span>
          <TextInput
            textType="password"
            autoComplete="current-password"
            enterKeyHint="next"
            value={password}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
            isRequired={true}
          />
        </label>
        <label className="panel-field">
          <span>Code actuel</span>
          <TextInput
            textType="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            enterKeyHint="go"
            maxLength={6}
            value={code}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)}
            isRequired={true}
          />
        </label>
        <Message error={action.error} />
        <div>
          <Button
            buttonType="submit"
            className={isAdmin ? '' : 'panel-danger-button'}
            state={action.busy ? 'submitting' : ''}
          >
            {isAdmin ? 'Changer d’application' : 'Désactiver'}
          </Button>
        </div>
      </form>
    );
    if (!isAdmin) return form;
    return (
      <>
        <TotpLoginSetting account={account} onDone={onDone} />
        {form}
      </>
    );
  }
  if (!setup) {
    return (
      <>
        <p className="panel-muted">
          {isAdmin
            ? 'Obligatoire pour un compte administrateur : un code temporaire protège votre connexion et le panel Admin.'
            : 'Fortement recommandé : protégez votre connexion avec un code temporaire.'}
        </p>
        <Message error={action.error} />
        <Button
          state={action.busy ? 'submitting' : ''}
          onClick={() =>
            void action.run(async () =>
              setSetup(
                await api.post<{ secret: string; otpauthUri: string }>('/api/account/totp/setup'),
              ),
            )
          }
        >
          Activer la double authentification
        </Button>
      </>
    );
  }
  return (
    <form
      className="panel-form panel-settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          await api.post('/api/account/totp/enable', { code });
          setSetup(null);
          setCode('');
          onDone();
        });
      }}
    >
      <p className="panel-muted">
        Ajoutez ce secret dans votre application d’authentification (Aegis, 1Password, Google
        Authenticator…), puis saisissez le code à 6 chiffres.
      </p>
      <code className="panel-secret">{setup.secret}</code>
      <a className="panel-link" href={setup.otpauthUri}>
        Ouvrir dans l’application d’authentification
      </a>
      <label className="panel-field">
        <span>Code à 6 chiffres</span>
        <TextInput
          textType="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          enterKeyHint="go"
          maxLength={6}
          value={code}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)}
          isRequired={true}
        />
      </label>
      <Message error={action.error} />
      <div className="panel-pop-up-buttons">
        <Button onClick={() => setSetup(null)}>Annuler</Button>
        <Button buttonType="submit" state={action.busy ? 'submitting' : ''}>
          Valider
        </Button>
      </div>
    </form>
  );
}
