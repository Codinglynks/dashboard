import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AdminOnly, AppShell, HomeRedirect } from './panel/AppShell';
import { InvitePage, SetupPage } from './panel/auth/AccountForms';
import { FromAppPage } from './panel/auth/FromAppPage';
import { LoginPage } from './panel/auth/LoginPage';
import { ReauthPopUp } from './panel/auth/TotpPopUp';
import { DashboardPage } from './panel/pages/DashboardPage';
import { GradesPage } from './panel/pages/GradesPage';
import { HomeworksPage } from './panel/pages/HomeworksPage';
import { TimetablePage } from './panel/pages/TimetablePage';
import { MessagingPage } from './panel/pages/MessagingPage';
import { SettingsPage } from './panel/pages/SettingsPage';
import { AccountPage } from './panel/pages/AccountPage';
import { AdminPage } from './panel/pages/AdminPage';
import { PrivacyPage } from './panel/pages/PrivacyPage';
import { NotFoundPage } from './panel/pages/NotFoundPage';
import { useAppRefresh } from './panel/appRefresh';
import { useNativeShell } from './panel/native/useNativeShell';
import { usePushNavigation } from './panel/push/usePush';

/** Ancien chemin, aussi utilisé par l'API au retour de Google (`?google=…`) : ouvre alors les Connexions. */
function SettingsRedirect() {
  const { search, hash } = useLocation();
  const fromGoogle = new URLSearchParams(search).has('google');
  return <Navigate to={`/app/0/settings${fromGoogle ? '/connexions' : hash}`} replace />;
}

/**
 * Routes : mêmes chemins qu'Ecole Directe Plus (`/app/:userId/<page>`, `userId` = index de l'élève), plus
 * les pages du panel (agenda, Gmail, admin). Les tâches sont dans le Cahier de texte. Les anciens chemins du panel redirigent ici.
 */
export function App() {
  useAppRefresh();
  usePushNavigation();
  useNativeShell();
  return (
    <>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/from-app" element={<FromAppPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/setup" element={<SetupPage />} />
        <Route path="/invite/:token" element={<InvitePage />} />
        <Route path="/" element={<Navigate to="/app" replace />} />
        <Route path="/app" element={<AppShell />} />
        <Route path="/app/:userId" element={<AppShell />}>
          <Route index element={<HomeRedirect />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="grades" element={<GradesPage />} />
          <Route path="homeworks" element={<HomeworksPage />} />
          {/* Les tâches sont dans le Cahier de texte : l'ancienne page Tâches y redirige */}
          <Route path="tasks" element={<Navigate to="../homeworks" replace />} />
          {/* L'emploi du temps d'EDP est affiché par l'Agenda (couche « Cours ») */}
          <Route path="timetable" element={<Navigate to="../agenda" replace />} />
          <Route path="agenda" element={<TimetablePage />} />
          <Route path="messaging" element={<MessagingPage source="ecoledirecte" />} />
          <Route path="gmail" element={<MessagingPage source="gmail" />} />
          <Route path="settings/:section?" element={<SettingsPage />} />
          <Route path="account" element={<AccountPage />} />
          <Route
            path="admin"
            element={
              <AdminOnly>
                <AdminPage />
              </AdminOnly>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        {/* Anciens chemins du panel */}
        <Route path="/notes" element={<Navigate to="/app/0/grades" replace />} />
        <Route path="/tasks" element={<Navigate to="/app/0/homeworks" replace />} />
        <Route path="/week" element={<Navigate to="/app/0/agenda" replace />} />
        <Route path="/mail" element={<Navigate to="/app/0/gmail" replace />} />
        <Route path="/settings" element={<SettingsRedirect />} />
        <Route path="/admin" element={<Navigate to="/app/0/admin" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <ReauthPopUp />
    </>
  );
}
