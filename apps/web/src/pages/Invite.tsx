import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { InvitationInfo } from '@panel/shared';
import { api } from '../api';
import { useSession } from '../session';
import { Alert, Button, ErrorBox, Field, Spinner, useAction, useLoad } from '../ui';

/** Page ouverte depuis un lien à usage unique : création de compte ou réinitialisation du mot de passe. */
export function Invite() {
  const { token = '' } = useParams();
  const { refresh } = useSession();
  const navigate = useNavigate();
  const info = useLoad(
    () => api.get<InvitationInfo>(`/api/auth/invitation/${encodeURIComponent(token)}`),
    [token],
  );
  const [form, setForm] = useState({ displayName: '', username: '', password: '' });
  const [finished, setFinished] = useState(false);
  const { busy, error, run } = useAction();

  if (info.loading)
    return (
      <div className="center">
        <Spinner />
      </div>
    );
  if (info.error || !info.data) {
    return (
      <div className="center">
        <div className="auth-box">
          <Alert tone="danger">Ce lien est invalide, expiré ou déjà utilisé.</Alert>
          <Link to="/login">Retour à la connexion</Link>
        </div>
      </div>
    );
  }
  const reset = info.data.kind === 'reset';
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  if (finished) {
    return (
      <div className="center">
        <div className="auth-box">
          <Alert tone="ok">Mot de passe modifié. Vous pouvez vous connecter.</Alert>
          <Link to="/login">Se connecter</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="center">
      <div className="auth-box">
        <h1>{reset ? 'Nouveau mot de passe' : 'Créer votre compte'}</h1>
        <form
          className="card form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              if (reset) {
                await api.post('/api/auth/reset-password', {
                  token,
                  password: form.password,
                  ...(info.data?.needsUsername ? { username: form.username } : {}),
                });
                setFinished(true);
              } else {
                await api.post('/api/auth/register', { token, ...form });
                await refresh();
                navigate('/settings', { replace: true });
              }
            });
          }}
        >
          {!reset && (
            <Field label="Nom affiché">
              <input value={form.displayName} onChange={set('displayName')} required />
            </Field>
          )}
          {(!reset || info.data.needsUsername) && (
            <Field label="Nom d'utilisateur">
              <input
                value={form.username}
                onChange={set('username')}
                autoCapitalize="none"
                autoComplete="username"
                required
              />
            </Field>
          )}
          <Field label="Mot de passe" hint="12 caractères minimum.">
            <input
              type="password"
              value={form.password}
              onChange={set('password')}
              autoComplete="new-password"
              minLength={12}
              required
            />
          </Field>
          <ErrorBox error={error} />
          <Button variant="primary" type="submit" busy={busy}>
            {reset ? 'Enregistrer' : 'Créer mon compte'}
          </Button>
        </form>
        {!reset && (
          <p className="empty">
            Vous pourrez ensuite rattacher Google et École Directe dans « Réglages ».
          </p>
        )}
      </div>
    </div>
  );
}
