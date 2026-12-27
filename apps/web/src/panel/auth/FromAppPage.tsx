/** Site ouvert par l'application Android pour rattacher Google : connecte le navigateur au même compte. */
import { useEffect, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../../api';
import { useSession } from '../../session';
import VLogin from '../../vendor/edp/components/Login/Login';
import { AuthFooter, FullPageLoading } from './LoginPage';
import './auth.css';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Login = VLogin as ComponentType<any>;

export function FromAppPage() {
  const { loading, user, refresh } = useSession();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [error, setError] = useState('');
  const opened = useRef(false);

  useEffect(() => {
    // Jeton à usage unique : une seule tentative, et il est aussitôt retiré de l'adresse.
    if (loading || opened.current) return;
    opened.current = true;
    navigate('/from-app', { replace: true });
    api
      .post('/api/auth/web-handoff/open', { token: hash.slice(1) || '-' })
      .then(refresh)
      .then(() => navigate('/app/0/settings/connexions', { replace: true }))
      .catch((err: unknown) => setError(errorMessage(err)));
  }, [hash, loading, navigate, refresh]);

  if (!error) return <FullPageLoading />;
  return (
    <Login
      title="Connexion impossible"
      info="Les liens ouverts par l'application sont à usage unique et expirent."
      footer={<AuthFooter />}
    >
      <p className="panel-auth-alert" role="alert">
        {error}
      </p>
      <Link className="button panel-auth-link-button" to={user ? '/app' : '/login'}>
        {user ? 'Retour à Panel' : 'Se connecter'}
      </Link>
    </Login>
  );
}
