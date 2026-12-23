/**
 * Cahier de texte (`/homeworks`) : page Homeworks d'EDP. Les tâches du panel y sont fusionnées avec les
 * devoirs École Directe par `EdpProvider` (src/edp/tasks-adapter.ts) : même carte, même regroupement par
 * jour ; les actions (effectué, modifier, supprimer, planifier) passent par le contexte d'EDP et sont
 * affichées par `PanelTaskHost`. Sans École Directe rattaché, le cahier ne contient que les tâches.
 */
import type { ComponentType } from 'react';
import { useLocation } from 'react-router-dom';
import { Button, PlusIcon } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { useRefreshHandler } from '../mobile/refresh';
import VHomeworks from '../../vendor/edp/components/app/Homeworks/Homeworks';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Homeworks = VHomeworks as ComponentType<any>;

export function HomeworksPage() {
  const edp = useEdp();
  const location = useLocation();
  useRefreshHandler(() => {
    edp.refreshApp();
    return edp.syncRevisions(true);
  });
  // Jour sélectionné dans le cahier (`#AAAA-MM-JJ;…`) : échéance proposée pour la nouvelle tâche.
  const selected = location.hash.slice(1).split(';')[0] ?? '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(selected) ? selected : undefined;
  return (
    <Homeworks
      isLoggedIn={edp.isLoggedIn}
      activeAccount={edp.activeAccount}
      fetchHomeworks={edp.fetchHomeworks}
      notebookHeaderActions={
        <Button
          className="panel-new-task-button"
          data-tour="new-task"
          onClick={(e: React.MouseEvent) => {
            e.stopPropagation();
            edp.openTaskAction({ kind: 'create', date });
          }}
        >
          <PlusIcon className="panel-plus-icon" />
          Nouvelle tâche
        </Button>
      }
    />
  );
}
