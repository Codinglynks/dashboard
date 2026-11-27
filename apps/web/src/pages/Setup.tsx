import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useSession } from '../session';
import { Alert, Button, ErrorBox, Field, Spinner, useAction } from '../ui';

/** Création du premier administrateur, protégée par un code affiché dans les logs du Worker. */
export function Setup() {
  const { user, refresh } = useSession();
  const navigate = useNavigate();
  const [needs, setNeeds] = useState<boolean | null>(null);
  const [form, setForm] = useState({ code: '', displayName: '', username: '', password: '' });
  const { busy, error, run } = useAction();

  useEffect(() => {
    api
      .get<{ needsBootstrap: boolean }>('/api/auth/bootstrap')
      .then((r) => setNeeds(r.needsBootstrap))
      .catch(() => setNeeds(false));
  }, []);

  if (user) return <Navigate to="/" replace />;
  if (needs === null)
    return (
      <div className="center">
        <Spinner />
      </div>
    );
  if (!needs) {
    return (
      <div className="center">
        <div className="auth-box">
          <Alert tone="info">L'instance est déjà initialisée.</Alert>
          <Link to="/login">Aller à la connexion</Link>
        </div>
      </div>
    );
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  return (
    <div className="center">
      <div className="auth-box">
        <h1>Première installation</h1>
        <Alert tone="info">
          Le code d'accès a été généré aléatoirement et écrit dans les{' '}
          <strong>logs du Worker API</strong> (<code>wrangler tail</code> ou Cloudflare → Workers →
          panel-api → Logs, ligne « [BOOTSTRAP] »).
        </Alert>
        <form
          className="card form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api.post('/api/auth/bootstrap', form);
              await refresh();
              navigate('/', { replace: true });
            });
          }}
        >
          <Field label="Code d'accès (logs)">
            <input
              value={form.code}
              onChange={set('code')}
              autoCapitalize="characters"
              autoComplete="off"
              required
            />
          </Field>
          <Field label="Nom affiché">
            <input value={form.displayName} onChange={set('displayName')} required />
          </Field>
          <Field label="Nom d'utilisateur">
            <input
              value={form.username}
              onChange={set('username')}
              autoCapitalize="none"
              autoComplete="username"
              required
            />
          </Field>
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
            Créer le compte administrateur
          </Button>
        </form>
      </div>
    </div>
  );
}
