/**
 * Barre d'onglets du bas sous 768px (Accueil, Cahier de texte, Agenda, Mail, Plus) et feuille « Plus ».
 * Au style de la barre d'EDP (`.header-menu`, `.header-button`, badges `.notifications`) : EDP masque ses libellés
 * et empile huit icônes sous 869px ; ici cinq onglets avec libellé. La barre d'EDP reste montée (elle calcule
 * les notifications) mais est masquée par mobile.css sous 768px. Au-dessus, rien n'est rendu.
 */
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useEdp } from '../../edp/EdpProvider';
import { AccountIcon, PadlockIcon, SettingsIcon } from '../../edp/components';
import { PRIVACY_PATH } from '../PrivacyLink';
import DashboardIcon from '../../vendor/edp/components/graphics/DashboardIcon';
import GradesIcon from '../../vendor/edp/components/graphics/GradesIcon';
import MessagingIcon from '../../vendor/edp/components/graphics/MessagingIcon';
import HomeworksIcon from '../../vendor/edp/components/graphics/HomeworksIconOfficial';
import LogoutIcon from '../../vendor/edp/components/graphics/LogoutIcon';
import { AdminIcon, AgendaIcon, MailIcon, MoreIcon } from '../icons';
import { PanelModal } from '../ui';
import { useRefreshAction } from './refresh';
import { activeTab, mobileTabs, moreEntries } from './navigation';
import type { MobileNavContext, MoreEntry, TabId } from './navigation';

export const MOBILE_QUERY = '(max-width: 767.98px)';

/** Vrai sous 768px (mise en page mobile). */
export function useIsMobileLayout(): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia?.(MOBILE_QUERY).matches ?? false);
  useEffect(() => {
    const mql = window.matchMedia?.(MOBILE_QUERY);
    if (!mql) return;
    const onChange = () => setMatches(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return matches;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const DashI = DashboardIcon as Any;
const HomeI = HomeworksIcon as Any;
const GradesI = GradesIcon as Any;
const MessagingI = MessagingIcon as Any;
const LogoutI = LogoutIcon as Any;

/** Flèche circulaire, même trait que les autres icônes de navigation. */
function RefreshI() {
  return (
    <svg viewBox="0 0 100 100" fill="none" aria-hidden="true">
      <path
        d="M80 50 A30 30 0 1 1 68 26"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <path
        d="M72 10 V30 H52"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function entryIcon(icon: MoreEntry['icon']): ReactNode {
  switch (icon) {
    case 'grades':
      return <GradesI />;
    case 'messaging':
      return <MessagingI />;
    case 'gmail':
      return <MailIcon />;
    case 'admin':
      return <AdminIcon />;
    case 'settings':
      return <SettingsIcon />;
    case 'account':
      return <AccountIcon />;
  }
}

export function MobileNav({ ctx, onLogout }: { ctx: MobileNavContext; onLogout: () => void }) {
  const mobile = useIsMobileLayout();
  const { pathname } = useLocation();
  const edp = useEdp();
  const [moreOpen, setMoreOpen] = useState(false);
  const refresh = useRefreshAction();
  const tabs = mobileTabs(ctx);
  const entries = moreEntries(ctx);
  const current = activeTab(pathname, tabs);
  const account = edp.activeAccount;
  const notifications = (edp.useUserData().get('notifications') ?? {}) as Record<string, number>;

  // La feuille se referme quand on change de page.
  useEffect(() => setMoreOpen(false), [pathname]);
  if (!mobile) return null;

  const icon = (id: TabId): ReactNode => {
    switch (id) {
      case 'dashboard':
        return <DashI />;
      case 'homeworks':
        return <HomeI />;
      case 'agenda':
        return <AgendaIcon />;
      case 'mail':
        return ctx.edLinked ? <MessagingI /> : <MailIcon />;
      case 'more':
        return <MoreIcon />;
    }
  };
  const badge = (id: TabId): number =>
    id === 'mail' && ctx.edLinked
      ? (notifications.messaging ?? 0)
      : id === 'more'
        ? (notifications.grades ?? 0) + (notifications.account ?? 0)
        : id === 'homeworks'
          ? (notifications.homeworks ?? 0)
          : 0;

  return (
    <>
      <nav className="mobile-tabbar" aria-label="Navigation principale">
        <ul className="mobile-tabbar-list">
          {tabs.map((tab) => {
            const selected = current === tab.id;
            const count = badge(tab.id);
            const content = (
              <>
                <span className="icon-container">
                  {icon(tab.id)}
                  {count > 0 && <span className="notifications">{count}</span>}
                </span>
                <span className="mobile-tab-label">{tab.label}</span>
              </>
            );
            return (
              <li key={tab.id} id={`tab-${tab.id}`}>
                {tab.page ? (
                  <Link
                    to={`/app/${account}/${tab.page}`}
                    className={`header-button mobile-tab${selected ? ' selected' : ''}`}
                    aria-label={tab.title}
                    aria-current={selected ? 'page' : undefined}
                  >
                    {content}
                  </Link>
                ) : (
                  <button
                    type="button"
                    className={`header-button mobile-tab${selected ? ' selected' : ''}`}
                    aria-label="Plus"
                    aria-haspopup="dialog"
                    aria-expanded={moreOpen}
                    onClick={() => setMoreOpen(true)}
                  >
                    {content}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
      {moreOpen && (
        <PanelModal className="panel-more-sheet" onClose={() => setMoreOpen(false)}>
          <h2>Plus</h2>
          <ul className="panel-more-list">
            {refresh && (
              <li>
                <button
                  type="button"
                  className="panel-more-link"
                  onClick={() => {
                    setMoreOpen(false);
                    void Promise.resolve(refresh());
                  }}
                >
                  <span className="panel-more-icon">
                    <RefreshI />
                  </span>
                  <span>Actualiser la page</span>
                </button>
              </li>
            )}
            {entries.map((entry) => (
              <li key={entry.page}>
                <Link to={`/app/${account}/${entry.page}`} className="panel-more-link">
                  <span className="panel-more-icon">{entryIcon(entry.icon)}</span>
                  <span>{entry.title}</span>
                </Link>
              </li>
            ))}
            <li>
              <Link to={PRIVACY_PATH} className="panel-more-link">
                <span className="panel-more-icon">
                  <PadlockIcon />
                </span>
                <span>Politique de confidentialité</span>
              </Link>
            </li>
            <li>
              <button type="button" className="panel-more-link" onClick={onLogout}>
                <span className="panel-more-icon">
                  <LogoutI />
                </span>
                <span>Se déconnecter</span>
              </button>
            </li>
          </ul>
        </PanelModal>
      )}
    </>
  );
}
