/**
 * Enveloppe des pages connectées (`/app/:userId/*`) : header et navigation d'EDP, sélecteur d'élève
 * (comptes parents, `PUT /api/ecoledirecte/student`), feuille de reconnexion École Directe quand le jeton
 * a expiré, et état des intégrations (École Directe, Pronote, Google) partagé avec les pages.
 *
 * Source des données scolaires : École Directe s'il est rattaché (par défaut), sinon Pronote s'il l'est.
 * `ed` est alors le statut de cette source, au même format : les pages d'EDP n'ont pas à les distinguer.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import type { EdStatus, GoogleStatus, PronoteStatus, SessionUser } from '@panel/shared';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { EdpProvider, useEdp } from '../edp/EdpProvider';
import { edData, SCHOOL_NAMES, setSchoolSource, toEdpAccounts } from '../edp/data';
import type { SchoolSource } from '../edp/data';
import { encouragementRenderers } from '../edp/encouragements';
import { taskRenderers } from '../edp/taskFooter';
import VHeader from '../vendor/edp/components/app/Header/Header';
import VLoginBottomSheet from '../vendor/edp/components/Login/LoginBottomSheet';
import { HomeworksIcon, PadlockIcon, PatchNotesIcon } from '../edp/components';
import { useCreateNotification } from '../vendor/edp/components/generic/PopUps/Notification';
import { EdLinkForm } from './EdLinkForm';
import { PronoteLinkForm } from './PronoteLinkForm';
import { avatarUrl } from './settings/avatar';
import { PanelTaskHost } from './tasks/PanelTaskHost';
import { useEdpShortcuts } from './shortcuts';
import { AdminIcon, AgendaIcon, MailIcon } from './icons';
import { effectiveHomePage } from './homePage';
import { MobileNav } from './mobile/MobileNav';
import { useKeyboardInset } from './mobile/keyboard';
import { GestureLayer } from './mobile/GestureLayer';
import { RefreshProvider } from './mobile/refresh';
import { renderSubjectGoal } from './grades/GradeGoals';
import { OnboardingGate } from './onboarding/OnboardingGate';
import { OfflineIndicator } from './offline/OfflineIndicator';
import { AnnouncementsHost } from './announcements/AnnouncementsHost';
import { PATCH_NOTES_HASH, PatchNotesHost, VersionTag } from './releases/PatchNotesHost';
import { isNativeApp } from './native/plugins';
import { UpdatePrompt } from './native/UpdatePrompt';
import { useRelease } from './releases/useRelease';
import { TourProvider } from './onboarding/Tour';
import { FullPageLoading, useAuthConfig } from './auth/LoginPage';
import type { AuthConfig } from './auth/LoginPage';
import { PrivacyConsentPage } from './auth/PrivacyConsent';
import { TotpSetupPage } from './auth/TotpSetupPage';
import { PRIVACY_PATH } from './PrivacyLink';
import { usePushSync } from './push/usePush';
import './panel.css';
import './header.css';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Header = VHeader as ComponentType<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const LoginBottomSheet = VLoginBottomSheet as ComponentType<any>;

/** Signature de `addNotification` (EDP) : le second argument n'a pas de valeur par défaut. */
type AddNotification = (
  content: ReactNode,
  options: { customClass?: string; timer?: number | 'infinite' },
) => void;

export interface Integrations {
  user: SessionUser;
  config: AuthConfig;
  /** Statut de la source des données scolaires (École Directe, ou Pronote à défaut). */
  ed: EdStatus | null;
  /** Source affichée et son nom (« École Directe », « Pronote »). */
  school: SchoolSource;
  schoolName: string;
  /** Statuts propres à chaque intégration (paramètres, assistant). */
  edAccount: EdStatus | null;
  pronote: PronoteStatus | null;
  google: GoogleStatus | null;
  /** École Directe rattaché, élève choisi et jeton valide : les pages École Directe peuvent charger. */
  edReady: boolean;
  reloadEd: () => Promise<void>;
  reloadGoogle: () => Promise<void>;
  openEdReconnect: () => void;
}

const IntegrationsContext = createContext<Integrations | null>(null);

export function useIntegrations(): Integrations {
  const value = useContext(IntegrationsContext);
  if (!value) throw new Error('useIntegrations doit être utilisé dans <AppShell>');
  return value;
}

/** Lien vers une page de l'application pour l'élève actif. */
export function useAppLink(): (page: string) => string {
  const { activeAccount } = useEdp();
  return useCallback((page: string) => `/app/${activeAccount}/${page}`, [activeAccount]);
}

/** Header d'EDP (il rend lui-même la page courante, via <Outlet />, dans `main.content`). */
function ShellContent() {
  const edp = useEdp();
  const integrations = useIntegrations();
  const { logout } = useSession();
  const navigate = useNavigate();
  const { user, ed, google, config } = integrations;
  useKeyboardInset();
  usePushSync(user.id);
  const { release, version, unread: releaseUnread, markSeen: markReleaseSeen } = useRelease();
  const hasRelease = release !== null;
  const account = edp.activeAccount;
  const edEnabled = Boolean(ed?.linked);
  const gmailEnabled = Boolean(google?.enabled && google.gmailEnabled);

  const extraNavigationButtons = useMemo(
    () =>
      [
        // Les tâches sont dans le Cahier de texte : sans École Directe, l'entrée d'EDP (masquée) est
        // remplacée par celle-ci, à la place de l'ancienne entrée « Tâches ».
        {
          enabled: !edEnabled,
          id: 6,
          name: 'homeworks',
          title: 'Cahier de texte',
          link: `/app/${account}/homeworks`,
          icon: <HomeworksIcon />,
          notifications: 0,
          isNew: false,
        },
        {
          enabled: true,
          id: 7,
          name: 'agenda',
          title: 'Agenda',
          link: `/app/${account}/agenda`,
          icon: <AgendaIcon />,
          notifications: 0,
          isNew: false,
        },
        {
          enabled: gmailEnabled,
          id: 8,
          name: 'gmail',
          title: 'Gmail',
          link: `/app/${account}/gmail`,
          icon: <MailIcon />,
          notifications: 0,
          isNew: false,
        },
        {
          enabled: user.role === 'admin',
          id: 9,
          name: 'admin',
          title: 'Admin',
          link: `/app/${account}/admin`,
          icon: <AdminIcon />,
          notifications: 0,
          isNew: false,
        },
      ].filter((b) => b.enabled),
    [account, edEnabled, gmailEnabled, user.role],
  );

  // Liens du menu du compte, après « Paramètres » et « Compte ».
  const accountMenuLinks = useMemo(
    () => [
      {
        id: 'privacy-page',
        to: PRIVACY_PATH,
        title: 'Confidentialité',
        icon: <PadlockIcon />,
      },
      ...(hasRelease
        ? [
            {
              id: 'patch-notes',
              to: PATCH_NOTES_HASH,
              title: 'Patch Notes',
              icon: <PatchNotesIcon />,
            },
          ]
        : []),
    ],
    [hasRelease],
  );

  // Raccourcis clavier d'EDP (Ctrl + Alt + …), sur les pages réellement disponibles.
  const shortcutPages = useMemo(
    () => [
      'dashboard',
      ...(edEnabled ? ['grades', 'homeworks', 'messaging'] : []),
      // Sans École Directe, « homeworks » vient des entrées du panel (Cahier de texte des tâches).
      ...extraNavigationButtons.map((b) => b.name),
    ],
    [edEnabled, extraNavigationButtons],
  );
  // EDP exige un second argument (`{ customClass, timer }`) : on le fournit ici pour que les raccourcis
  // (Ctrl + Alt + T / D…) n'appellent jamais `addNotification` avec un seul argument.
  const addNotification = (useCreateNotification as () => AddNotification | undefined)();
  const notify = useCallback(
    (content: ReactNode) => addNotification?.(content, {}),
    [addNotification],
  );
  useEdpShortcuts(shortcutPages, notify);

  const doLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <>
      <Header
        accountsList={edp.accountsListState}
        activeAccount={account}
        setActiveAccount={edp.setActiveAccount}
        isLoggedIn={edp.isLoggedIn}
        fetchUserTimeline={edp.fetchUserTimeline}
        timeline={edp.timeline}
        isFullScreen={edp.isFullScreen}
        isTabletLayout={edp.isTabletLayout}
        logout={() => void doLogout()}
        edEnabled={edEnabled}
        extraNavigationButtons={extraNavigationButtons}
        accountMenuLinks={accountMenuLinks}
      />
      <MobileNav
        ctx={{ edLinked: edEnabled, gmailEnabled, isAdmin: user.role === 'admin' }}
        patchNotes={hasRelease}
        onLogout={() => void doLogout()}
      />
      <GestureLayer />
      <OfflineIndicator />
      <VersionTag version={version} />
      <AnnouncementsHost>
        <PatchNotesHost release={release} unread={releaseUnread} onSeen={markReleaseSeen} />
        {isNativeApp() && !releaseUnread && <UpdatePrompt />}
      </AnnouncementsHost>
      {edEnabled && !edp.isLoggedIn && ed?.needsReauth && integrations.school === 'pronote' && (
        <LoginBottomSheet
          explanation="Votre session Pronote a expiré : reconnectez-vous pour mettre à jour vos données."
          onClose={() => undefined}
        >
          <PronoteLinkForm
            id="login-form"
            url={integrations.pronote?.url ?? ''}
            kind={integrations.pronote?.kind}
            identifiant={integrations.pronote?.username}
            onDone={async () => {
              await integrations.reloadEd();
              edp.setIsLoggedIn(true);
              edp.refreshApp();
            }}
          />
        </LoginBottomSheet>
      )}
      {edEnabled &&
        !edp.isLoggedIn &&
        ed?.needsReauth &&
        integrations.school === 'ecoledirecte' && (
          <LoginBottomSheet
            explanation={
              config.edServerEnabled
                ? 'Votre session École Directe a expiré : reconnectez-vous pour mettre à jour vos données.'
                : 'Votre session École Directe a expiré, mais le relais École Directe n’est pas configuré sur cette instance.'
            }
            onClose={() => undefined}
          >
            {config.edServerEnabled && (
              <EdLinkForm
                mode="link"
                id="login-form"
                passwordSaved={ed.passwordSaved}
                onDone={async () => {
                  await integrations.reloadEd();
                  edp.setIsLoggedIn(true);
                  edp.refreshApp();
                }}
              />
            )}
          </LoginBottomSheet>
        )}
    </>
  );
}

/** Route protégée `/app/:userId` : session requise, puis chargement des statuts d'intégration. */
export function AppShell() {
  const { user, loading } = useSession();
  const config = useAuthConfig();
  const { userId } = useParams();
  const navigate = useNavigate();
  const [edAccount, setEdAccount] = useState<EdStatus | null | undefined>(undefined);
  const [pronote, setPronote] = useState<PronoteStatus | null | undefined>(undefined);
  const [google, setGoogle] = useState<GoogleStatus | null | undefined>(undefined);
  // Jeton expiré signalé par une réponse 409 : la feuille de reconnexion s'ouvre sans attendre le statut.
  const [reauth, setReauth] = useState(false);

  // Statut illisible (hors ligne, erreur passagère) : ce n'est pas « non rattaché ». La dernière valeur
  // connue est gardée, et la source affichée ne change pas sur une simple erreur.
  const [statusUnknown, setStatusUnknown] = useState(false);
  const reloadEd = useCallback(async () => {
    const unknown = Symbol('inconnu');
    const [edStatus, pronoteStatus] = await Promise.all([
      edData.status().catch(() => unknown),
      // Pronote désactivé sur l'instance (DISABLE_PRONOTE) : 404, sans objet.
      edData
        .pronoteStatus()
        .catch((err: unknown) => (err instanceof ApiError && err.status === 404 ? null : unknown)),
    ]);
    setEdAccount((prev) => (edStatus === unknown ? (prev ?? null) : (edStatus as EdStatus)));
    setPronote((prev) =>
      pronoteStatus === unknown ? (prev ?? null) : (pronoteStatus as PronoteStatus | null),
    );
    setStatusUnknown(edStatus === unknown || pronoteStatus === unknown);
    setReauth(false);
  }, []);

  // École Directe reste la source par défaut ; Pronote ne la remplace que s'il est seul rattaché.
  const derived: SchoolSource = !edAccount?.linked && pronote?.linked ? 'pronote' : 'ecoledirecte';
  const schoolKey = user ? `panel:school:${user.id}` : null;
  let school = derived;
  if (statusUnknown && schoolKey) {
    try {
      const stored = localStorage.getItem(schoolKey);
      if (stored === 'pronote' || stored === 'ecoledirecte') school = stored;
    } catch {
      /* stockage indisponible : source déduite */
    }
  }
  useEffect(() => {
    if (!schoolKey || statusUnknown || edAccount === undefined || pronote === undefined) return;
    try {
      localStorage.setItem(schoolKey, derived);
    } catch {
      /* stockage indisponible */
    }
  }, [schoolKey, statusUnknown, edAccount, pronote, derived]);
  // Avant le rendu des pages : leurs requêtes partent vers la bonne source.
  setSchoolSource(school);
  const active =
    edAccount === undefined || pronote === undefined
      ? undefined
      : school === 'pronote'
        ? pronote
        : edAccount;
  const ed = useMemo(
    () => (active && reauth ? { ...active, needsReauth: true } : active),
    [active, reauth],
  );
  const reloadGoogle = useCallback(async () => {
    try {
      setGoogle(await api.get<GoogleStatus>('/api/google/status'));
    } catch {
      setGoogle(null);
    }
  }, []);

  // Tant que la politique de confidentialité n'est pas acceptée, l'API refuse tout sauf l'acceptation.
  const privacyPending = user?.privacyAccepted === false;
  // Même chose pour un administrateur sans double authentification, jusqu'à son ajout.
  const totpPending = user?.totpSetupRequired === true;
  useEffect(() => {
    if (!user || privacyPending || totpPending) return;
    void reloadEd();
    void reloadGoogle();
  }, [user, privacyPending, totpPending, reloadEd, reloadGoogle]);

  // Photo de profil déposée sur le panel : elle remplace l'image d'EDP (absente) dans le header et la page Compte.
  // L'API ne donne pas l'email École Directe : celui du compte Google relié est affiché, s'il y en a un.
  const accounts = useMemo(() => {
    const picture = user?.avatarVersion ? avatarUrl(user.avatarVersion) : '';
    return toEdpAccounts(ed ?? null, user?.displayName ?? '').map((a) => ({
      ...a,
      picture,
      email: google?.email ?? '',
      lastConnection: user?.lastLoginAt,
    }));
  }, [ed, user?.displayName, user?.avatarVersion, user?.lastLoginAt, google?.email]);
  const selectedIndex = Math.max(
    0,
    ed?.linked ? ed.students.findIndex((s) => s.id === ed.selectedStudentId) : 0,
  );
  const requested = Number.parseInt(userId ?? '', 10);
  const activeAccount =
    Number.isInteger(requested) && requested >= 0 && requested < accounts.length
      ? requested
      : selectedIndex;

  // Un autre élève choisi dans l'URL ou le sélecteur : on l'enregistre côté serveur.
  useEffect(() => {
    if (!ed?.linked) return;
    const student = ed.students[activeAccount];
    if (student && student.id !== ed.selectedStudentId) {
      void edData
        .selectStudent(student.id)
        .then(reloadEd)
        .catch(() => undefined);
    }
  }, [activeAccount, ed, reloadEd]);

  const onReauthRequired = useCallback(() => setReauth(true), []);

  const integrations = useMemo<Integrations | null>(() => {
    if (!user || !config || ed === undefined || google === undefined) return null;
    const edReady = Boolean(ed?.linked && !ed.needsReauth && ed.selectedStudentId);
    return {
      user,
      config,
      ed,
      school,
      schoolName: SCHOOL_NAMES[school],
      edAccount: edAccount ?? null,
      pronote: pronote ?? null,
      google,
      edReady,
      reloadEd,
      reloadGoogle,
      openEdReconnect: () => setReauth(true),
    };
  }, [user, config, ed, school, edAccount, pronote, google, reloadEd, reloadGoogle]);

  if (loading) return <FullPageLoading />;
  if (!user) return <Navigate to="/login" replace />;
  // Sur /app (sans page enfant) : la mise en page de connexion d'EDP rend un <Outlet />.
  if (privacyPending) return userId ? <Navigate to="/app" replace /> : <PrivacyConsentPage />;
  if (totpPending) return userId ? <Navigate to="/app" replace /> : <TotpSetupPage />;
  if (!integrations) return <FullPageLoading />;
  // Page d'accueil choisie (Paramètres, assistant de première connexion), si elle est disponible.
  const home = effectiveHomePage(user.homePage, ed ?? null, google ?? null);
  if (userId !== String(activeAccount)) {
    const rest = window.location.pathname.split('/').slice(3).join('/') || home;
    return <Navigate to={`/app/${activeAccount}/${rest}`} replace />;
  }

  return (
    <IntegrationsContext.Provider value={integrations}>
      {/* Autre source scolaire : les données d'EDP de l'ancienne source sont oubliées (nouveau magasin). */}
      <EdpProvider
        key={school}
        accounts={accounts}
        activeAccount={activeAccount}
        onActiveAccountChange={(index) => {
          // Le header d'EDP rappelle setActiveAccount au montage : rien à faire si l'élève ne change pas.
          if (index === activeAccount) return;
          const rest = window.location.pathname.split('/').slice(3).join('/') || home;
          navigate(`/app/${index}/${rest}`);
        }}
        edReady={integrations.edReady}
        onReauthRequired={onReauthRequired}
        edLinked={Boolean(ed?.linked)}
        studentId={ed?.linked ? (ed.selectedStudentId ?? null) : null}
        canPlan={Boolean(google?.enabled && google.features.calendar && !google.needsReauth)}
        taskRenderers={taskRenderers}
        encouragementRenderers={encouragementRenderers}
        subjectGoalRenderer={renderSubjectGoal}
      >
        <TourProvider>
          <OnboardingGate>
            <RefreshProvider>
              <ShellContent />
            </RefreshProvider>
            <PanelTaskHost />
          </OnboardingGate>
        </TourProvider>
      </EdpProvider>
    </IntegrationsContext.Provider>
  );
}

/** Index de `/app/:userId` : redirige vers la page d'accueil choisie (tableau de bord par défaut). */
export function HomeRedirect() {
  const { user, ed, google } = useIntegrations();
  return <Navigate to={effectiveHomePage(user.homePage, ed, google)} replace />;
}

/** Route réservée aux administrateurs. */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { user } = useIntegrations();
  if (user.role !== 'admin') return <Navigate to="../dashboard" replace />;
  return <>{children}</>;
}
