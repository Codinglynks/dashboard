import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { DashboardIcon } from './vendor/edp/icons/DashboardIcon';
import { GradesIcon } from './vendor/edp/icons/GradesIcon';
import { HomeworksIcon } from './vendor/edp/icons/HomeworksIcon';
import { MessagingIcon } from './vendor/edp/icons/MessagingIcon';
import { TimetableIcon } from './vendor/edp/icons/TimetableIcon';
import type { ReactNode } from 'react';
import { Admin } from './pages/Admin';
import { Invite } from './pages/Invite';
import { Login } from './pages/Login';
import { Mail } from './pages/Mail';
import { Notes } from './pages/Notes';
import { Settings } from './pages/Settings';
import { Setup } from './pages/Setup';
import { Tasks } from './pages/Tasks';
import { Today } from './pages/Today';
import { Week } from './pages/Week';
import { useSession } from './session';
import { Button, Spinner } from './ui';

/** Icônes de la barre de navigation : SVG d'Ecole Directe Plus (vendor/edp), emojis pour le reste. */
const NAV_ITEMS: { id: string; to: string; label: string; icon: ReactNode; admin?: boolean }[] = [
  { id: 'dashboard', to: '/', label: 'Tableau de bord', icon: <DashboardIcon /> },
  { id: 'grades', to: '/notes', label: 'Notes', icon: <GradesIcon /> },
  { id: 'homeworks', to: '/tasks', label: 'Devoirs', icon: <HomeworksIcon /> },
  { id: 'timetable', to: '/week', label: 'Calendrier', icon: <TimetableIcon /> },
  { id: 'messaging', to: '/mail', label: 'Messagerie', icon: <MessagingIcon /> },
  { id: 'settings', to: '/settings', label: 'Réglages', icon: <span aria-hidden="true">⚙️</span> },
  {
    id: 'admin',
    to: '/admin',
    label: 'Admin',
    icon: <span aria-hidden="true">🛡️</span>,
    admin: true,
  },
];

function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useSession();
  const { pathname } = useLocation();
  const items = NAV_ITEMS.filter((i) => !i.admin || user?.role === 'admin');
  return (
    <div className="app">
      <div className="header-container">
        <header className="header-menu">
          <div className="header-logo-container">
            <span className="brand">Panel</span>
          </div>
          <nav className="navbar" aria-label="Navigation principale">
            <ul className="header-button-list">
              {items.map((i) => (
                <li key={i.id} id={i.id} className="header-button-container">
                  <NavLink
                    to={i.to}
                    end={i.to === '/'}
                    className={({ isActive }) => `header-button ${isActive ? 'selected' : ''}`}
                    aria-label={i.label}
                  >
                    <div className="icon-container">{i.icon}</div>
                    <span className="header-button-title">{i.label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="header-account">
            <span className="who">{user?.displayName}</span>
            <Button small variant="ghost" onClick={() => void logout()}>
              Déconnexion
            </Button>
          </div>
        </header>
      </div>
      <main className="content">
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
        path="/notes"
        element={
          <Protected>
            <Notes />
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
