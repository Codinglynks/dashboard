import { useState } from 'react';
import type { AccountInfo } from '@panel/shared';
import { api } from '../api';
import { Alert, Badge, Button, Card, ErrorBox, Field, Spinner, useAction, useLoad } from '../ui';

function PasswordForm({ account, onDone }: { account: AccountInfo; onDone: () => void }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', username: '' });
  const [ok, setOk] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await api.post('/api/account/password', {
            ...(account.hasPassword
              ? { currentPassword: form.currentPassword }
              : { username: form.username }),
            newPassword: form.newPassword,
          });
          setForm({ currentPassword: '', newPassword: '', username: '' });
          setOk(true);
          onDone();
        });
      }}
    >
      {account.hasPassword ? (
        <Field label="Mot de passe actuel">
          <input
            type="password"
            autoComplete="current-password"
            value={form.currentPassword}
            onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
            required
          />
        </Field>
      ) : (
        <Field label="Nom d'utilisateur">
          <input
            autoCapitalize="none"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            required
          />
        </Field>
      )}
      <Field
        label={account.hasPassword ? 'Nouveau mot de passe' : 'Mot de passe'}
        hint="12 caractères minimum."
      >
        <input
          type="password"
          autoComplete="new-password"
          minLength={12}
          value={form.newPassword}
          onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
          required
        />
      </Field>
      {ok && <Alert tone="ok">Mot de passe enregistré.</Alert>}
      <ErrorBox error={error} />
      <Button type="submit" busy={busy}>
        {account.hasPassword ? 'Changer le mot de passe' : 'Créer un mot de passe'}
      </Button>
    </form>
  );
}

function TotpPanel({ account, onDone }: { account: AccountInfo; onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();

  if (!account.hasPassword)
    return (
      <p className="empty">
        Créez d'abord un mot de passe pour activer la double authentification.
      </p>
    );

  if (account.totpEnabled) {
    return (
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api.post('/api/account/totp/disable', { password, code });
            setPassword('');
            setCode('');
            onDone();
          });
        }}
      >
        <Alert tone="ok">La double authentification (TOTP) est active.</Alert>
        <Field label="Mot de passe">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
        </Field>
        <Field label="Code actuel">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="numeric"
            maxLength={6}
            required
          />
        </Field>
        <ErrorBox error={error} />
        <Button variant="danger" type="submit" busy={busy}>
          Désactiver
        </Button>
      </form>
    );
  }

  if (!setup) {
    return (
      <>
        <Alert tone="warn">
          Fortement recommandé : protégez votre connexion par mot de passe avec un code temporaire.
        </Alert>
        <ErrorBox error={error} />
        <Button
          variant="primary"
          busy={busy}
          onClick={() => void run(async () => setSetup(await api.post('/api/account/totp/setup')))}
        >
          Activer la double authentification
        </Button>
      </>
    );
  }

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await api.post('/api/account/totp/enable', { code });
          setSetup(null);
          setCode('');
          onDone();
        });
      }}
    >
      <p>
        Ajoutez ce secret dans votre application d'authentification (Google Authenticator, Aegis,
        1Password…), puis saisissez le code à 6 chiffres.
      </p>
      <div className="mono card">{setup.secret}</div>
      <a href={setup.otpauthUri}>Ouvrir dans l'application d'authentification</a>
      <Field label="Code à 6 chiffres">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          inputMode="numeric"
          maxLength={6}
          required
          autoComplete="one-time-code"
        />
      </Field>
      <ErrorBox error={error} />
      <div className="btn-row">
        <Button variant="primary" type="submit" busy={busy}>
          Confirmer
        </Button>
        <Button type="button" onClick={() => setSetup(null)}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

export function SecuritySection() {
  const account = useLoad(() => api.get<AccountInfo>('/api/account'));
  const a = account.data;
  return (
    <Card
      title={
        <>
          Sécurité{' '}
          {a &&
            (a.totpEnabled ? (
              <Badge tone="ok">TOTP actif</Badge>
            ) : (
              <Badge tone="warn">TOTP inactif</Badge>
            ))}
        </>
      }
    >
      {account.loading && !a && <Spinner />}
      <ErrorBox error={account.error} />
      {a && (
        <>
          <PasswordForm account={a} onDone={() => void account.reload()} />
          <hr style={{ border: 0, borderTop: '1px solid var(--border)', width: '100%' }} />
          <TotpPanel account={a} onDone={() => void account.reload()} />
        </>
      )}
    </Card>
  );
}
