import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Admin } from './pages/Admin';
import { Invite } from './pages/Invite';
import { Login } from './pages/Login';
import { Mail } from './pages/Mail';
import { Settings } from './pages/Settings';
import { Setup } from './pages/Setup';
import { Tasks } from './pages/Tasks';
import { Today } from './pages/Today';
import { Week } from './pages/Week';
import { useSession } from './session';
import { Button, Spinner } from './ui';

function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useSession();
  const { pathname } = useLocation();
  const items: { to: string; label: string; ico: string }[] = [
    { to: '/', label: "Aujourd'hui", ico: '🏠' },
    { to: '/week', label: 'Semaine', ico: '🗓️' },
    { to: '/tasks', label: 'Tâches', ico: '✅' },
    { to: '/mail', label: 'Mails', ico: '✉️' },
    { to: '/settings', label: 'Réglages', ico: '⚙️' },
    ...(user?.role === 'admin' ? [{ to: '/admin', label: 'Admin', ico: '🛡️' }] : []),
  ];
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Panel</span>
        <span className="who">
          {user?.displayName}
          <Button small variant="ghost" onClick={() => void logout()}>
            Déconnexion
          </Button>
        </span>
      </header>
      <nav className="nav" aria-label="Navigation principale">
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.to === '/'}>
            <span className="ico" aria-hidden="true">
              {i.ico}
            </span>
            {i.label}
          </NavLink>
        ))}
      </nav>
      <main>
        {/* La clé relance l'animation d'entrée à chaque changement de page. */}
        <div key={pathname} className="page-enter">
          {children}
        </div>
      </main>
    </div>
  );
}

function Protected({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { user, loading } = useSession();
  if (loading) {
    return (
      <div className="center">
        <Spinner />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return <Shell>{children}</Shell>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/setup" element={<Setup />} />
      <Route path="/invite/:token" element={<Invite />} />
      <Route
        path="/"
        element={
          <Protected>
            <Today />
          </Protected>
        }
      />
      <Route
        path="/week"
        element={
          <Protected>
            <Week />
          </Protected>
        }
      />
      <Route
        path="/tasks"
        element={
          <Protected>
            <Tasks />
          </Protected>
        }
      />
      <Route
        path="/mail"
        element={
          <Protected>
            <Mail />
          </Protected>
        }
      />
      <Route
        path="/settings"
        element={
          <Protected>
            <Settings />
          </Protected>
        }
      />
      <Route
        path="/admin"
        element={
          <Protected admin>
            <Admin />
          </Protected>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
