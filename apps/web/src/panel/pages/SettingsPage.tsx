/**
 * Paramètres : une sous-page par catégorie (`settings/:section`), avec le style des Paramètres d'EDP. Sur ordinateur,
 * le menu reste à gauche du contenu ; sous 768px, `settings` affiche le menu seul et chaque sous-page a son retour.
 */
import { useEffect } from 'react';
import type { ComponentType } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import {
  BackArrow,
  ClockIcon,
  DownloadIcon,
  ExtensionIcon,
  PadlockIcon,
  SunIcon,
} from '../../edp/components';
import { BellIcon, KeyboardIcon, SettingsIcon, SlidersIcon } from '../icons';
import { useIsMobileLayout } from '../mobile/MobileNav';
import { isNativeApp, PanelUpdate } from '../native/plugins';
import { PrivacyLink } from '../PrivacyLink';
import { AccountSection } from '../settings/AccountSection';
import { AdvancedSection } from '../settings/AdvancedSection';
import { ConnectionsSection } from '../settings/ConnectionsSection';
import { DisplaySection } from '../settings/DisplaySection';
import { GeneralSection } from '../settings/GeneralSection';
import { NotificationsSection } from '../settings/NotificationsSection';
import { findSection, sectionFromHash, SETTINGS_SECTIONS } from '../settings/sections';
import type { SettingsSectionId } from '../settings/sections';
import { ShortcutsSection } from '../settings/ShortcutsSection';
import { TimeRulesSection } from '../settings/TimeRulesSection';
import '../../vendor/edp/components/app/Settings/Settings.css';
import '../../vendor/edp/components/generic/buttons/GoBackArrow.css';

const CONTENT: Record<
  SettingsSectionId,
  { Icon: ComponentType<{ className?: string }>; Section: ComponentType }
> = {
  affichage: { Icon: SunIcon, Section: DisplaySection },
  general: { Icon: SettingsIcon, Section: GeneralSection },
  notifications: { Icon: BellIcon, Section: NotificationsSection },
  connexions: { Icon: ExtensionIcon, Section: ConnectionsSection },
  'temps-libre': { Icon: ClockIcon, Section: TimeRulesSection },
  securite: { Icon: PadlockIcon, Section: AccountSection },
  raccourcis: { Icon: KeyboardIcon, Section: ShortcutsSection },
  avance: { Icon: SlidersIcon, Section: AdvancedSection },
};

function SettingsMenu({ current }: { current?: SettingsSectionId }) {
  return (
    <nav className="panel-settings-menu" aria-label="Catégories des paramètres">
      <ul className="folders-container">
        {SETTINGS_SECTIONS.map(({ id, title }) => {
          const { Icon } = CONTENT[id];
          return (
            <li key={id} className="folder-button-container">
              <Link
                to={`../settings/${id}`}
                className={`folder-button${id === current ? ' selected-folder' : ''}`}
                aria-current={id === current ? 'page' : undefined}
              >
                <Icon className="folder-icon-tooltip" />
                {title}
              </Link>
            </li>
          );
        })}
        {/* Application Android : écran natif. */}
        {isNativeApp() && (
          <li className="folder-button-container">
            <button
              type="button"
              className="folder-button"
              onClick={() => void PanelUpdate.openScreen()}
            >
              <DownloadIcon className="folder-icon-tooltip" />
              Mise à jour
            </button>
          </li>
        )}
      </ul>
      <div id="diverse-links">
        <Link to="../account">Compte</Link> •{' '}
        <Link to="../account#a-propos">À propos de Panel</Link> • <PrivacyLink />
      </div>
    </nav>
  );
}

export function SettingsPage() {
  const params = useParams();
  const { hash } = useLocation();
  const mobile = useIsMobileLayout();
  const requested = findSection(params.section);
  const section = requested ?? (mobile ? undefined : SETTINGS_SECTIONS[0]);

  useEffect(() => {
    document.title = `${section?.title ?? 'Paramètres'} • Panel`;
    document.querySelector('main.content')?.scrollTo(0, 0);
  }, [section]);

  if (!requested) {
    const anchored = sectionFromHash(hash);
    if (anchored) return <Navigate to={`../settings/${anchored}`} replace />;
    if (params.section) return <Navigate to="../settings" replace />;
  }

  const Section = section && CONTENT[section.id].Section;
  return (
    <div id="settings">
      <div id="settings-box">
        {mobile && section ? (
          <div className="panel-settings-back">
            <Link to="../settings" className="go-back-arrow" aria-label="Retour aux paramètres">
              <BackArrow />
            </Link>
            <h1>{section.title}</h1>
          </div>
        ) : (
          <h1>Paramètres</h1>
        )}
        <div className="panel-settings-layout">
          {!(mobile && section) && <SettingsMenu current={section?.id} />}
          {section && Section && (
            <section id="advanced-settings" className="panel-settings" aria-label={section.title}>
              {!mobile && <h2 className="heading">{section.title}</h2>}
              <Section />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
