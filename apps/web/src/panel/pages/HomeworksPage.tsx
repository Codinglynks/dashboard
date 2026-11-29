/**
 * Cahier de texte (`/homeworks`) : page Homeworks d'EDP. Les tâches du panel y sont fusionnées avec les
 * devoirs École Directe par `EdpProvider` (src/edp/tasks-adapter.ts) : même carte, même regroupement par
 * jour ; les actions (effectué, modifier, supprimer, planifier) passent par le contexte d'EDP.
 */
import type { ComponentType } from 'react';
import { useEdp } from '../../edp/EdpProvider';
import VHomeworks from '../../vendor/edp/components/app/Homeworks/Homeworks';
import { useIntegrations } from '../AppShell';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Homeworks = VHomeworks as ComponentType<any>;

export function HomeworksPage() {
  const edp = useEdp();
  const { ed } = useIntegrations();
  return (
    <Homeworks
      isLoggedIn={edp.isLoggedIn}
      activeAccount={edp.activeAccount}
      fetchHomeworks={edp.fetchHomeworks}
      edEnabled={Boolean(ed?.linked)}
    />
  );
}
