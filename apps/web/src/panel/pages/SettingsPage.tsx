/**
 * Paramètres : réglages d'affichage d'EDP (thème, mode d'affichage, barème, filtres, police Luciole…),
 * puis les réglages du panel (connexions Google / École Directe, temps libre, compte et sécurité).
 */
import { useEffect } from 'react';
import type { ComponentType } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useEdp } from '../../edp/EdpProvider';
import VSettings from '../../vendor/edp/components/app/Settings/Settings';
import { getCurrentSchoolYear } from '../../vendor/edp/utils/date';
import { PanelSettingsSections } from '../settings/PanelSettings';
import { PrivacyLink } from '../PrivacyLink';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Settings = VSettings as ComponentType<any>;

export function SettingsPage() {
  const edp = useEdp();
  const location = useLocation();

  // Lien direct vers une section (ex. #connexions depuis un message « non rattaché »).
  useEffect(() => {
    if (!location.hash) return;
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [location.hash]);

  return (
    <Settings
      usersSettings={{}}
      accountsList={edp.accountsListState}
      getCurrentSchoolYear={getCurrentSchoolYear}
      resetUserData={edp.refreshApp}
      panelSections={<PanelSettingsSections />}
      footerLinks={
        <>
          <Link to="../account">Compte et méthodes de connexion</Link> •{' '}
          <Link to="../account#a-propos">À propos de Panel</Link> • <PrivacyLink />
        </>
      }
    />
  );
}
