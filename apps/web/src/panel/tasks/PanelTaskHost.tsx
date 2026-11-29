/**
 * Fenêtres d'action sur les tâches du Cahier de textes (création, modification, suppression,
 * planification), ouvertes depuis les cartes d'EDP par `openTaskAction`. Montée une fois dans AppShell :
 * les mêmes actions marchent dans le Cahier de textes et dans le notebook de l'Accueil.
 */
import { Button } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { taskData } from '../../edp/tasks';
import { PanelModal, useAction } from '../ui';
import { PlanPopUp } from './PlanPopUp';
import { TaskEditor } from './TaskEditor';

function DeleteTaskPopUp({
  title,
  onCancel,
  onConfirm,
}: {
  title: string;
  onCancel: () => void;
  onConfirm: () => Promise<unknown>;
}) {
  const action = useAction();
  return (
    <PanelModal className="panel-task-delete-pop-up" onClose={onCancel}>
      <h2>Supprimer la tâche</h2>
      <p>
        « {title} » sera supprimée définitivement. Un créneau déjà planifié reste dans votre agenda
        Google.
      </p>
      {action.error && <p className="panel-form-error">{action.error}</p>}
      <div className="panel-pop-up-buttons">
        <Button onClick={onCancel}>Annuler</Button>
        <Button
          className="panel-danger-button"
          state={action.busy ? 'submitting' : ''}
          disabled={action.busy}
          onClick={() => void action.run(onConfirm)}
        >
          Supprimer
        </Button>
      </div>
    </PanelModal>
  );
}

export function PanelTaskHost() {
  const edp = useEdp();
  const { taskAction: action, openTaskAction: open, timezone: tz } = edp;
  const close = () => open(null);

  return (
    <>
      {(action?.kind === 'create' || action?.kind === 'edit') && (
        <TaskEditor
          key={action.kind === 'edit' ? action.task.id : 'new'}
          task={action.kind === 'edit' ? action.task : null}
          linkedTo={action.kind === 'create' ? action.linkedTo : undefined}
          defaultDate={action.kind === 'create' ? action.date : undefined}
          tz={tz}
          onClose={close}
          onSaved={(task) => {
            edp.applyPanelTask(task);
            close();
          }}
          onDelete={(task) => open({ kind: 'delete', task })}
        />
      )}
      {action?.kind === 'delete' && (
        <DeleteTaskPopUp
          title={action.task.title}
          onCancel={close}
          onConfirm={async () => {
            await taskData.remove(action.task.id);
            edp.forgetPanelTask(action.task.id);
            close();
          }}
        />
      )}
      {action?.kind === 'plan' && (
        <PlanPopUp
          task={action.task}
          tz={tz}
          onClose={close}
          onScheduled={(task) => {
            edp.applyPanelTask(task);
            close();
          }}
        />
      )}
      {edp.taskError && (
        <PanelModal className="panel-task-error-pop-up" onClose={() => edp.setTaskError(null)}>
          <h2>Action impossible</h2>
          <p className="panel-form-error">{edp.taskError}</p>
          <div className="panel-pop-up-buttons">
            <Button onClick={() => edp.setTaskError(null)}>Fermer</Button>
          </div>
        </PanelModal>
      )}
    </>
  );
}
