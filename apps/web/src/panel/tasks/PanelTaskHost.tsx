/**
 * Fenêtres d'action sur les tâches du Cahier de textes (création, modification, suppression,
 * planification) et le plan de révision d'un contrôle, ouvertes depuis les cartes d'EDP par `openTaskAction`. Montée une fois dans AppShell :
 * les mêmes actions marchent dans le Cahier de textes et dans le notebook de l'Accueil.
 */
import type { ReactNode } from 'react';
import { Button } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { taskData } from '../../edp/tasks';
import { revisionOf, scheduledLabel } from '../../edp/tasks-adapter';
import { RevisionPopUp } from '../revision/RevisionPopUp';
import { PanelModal, useAction } from '../ui';
import { PlanPopUp } from './PlanPopUp';
import { TaskEditor } from './TaskEditor';

function DeleteTaskPopUp({
  heading = 'Supprimer la tâche',
  children,
  onCancel,
  onConfirm,
}: {
  heading?: string;
  children: ReactNode;
  onCancel: () => void;
  onConfirm: () => Promise<unknown>;
}) {
  const action = useAction();
  return (
    <PanelModal className="panel-task-delete-pop-up" onClose={onCancel}>
      <h2>{heading}</h2>
      <p>{children}</p>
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
  const revision =
    action?.kind === 'revision'
      ? revisionOf(action.exam.ref, edp.revisionPlans, edp.panelTasks)
      : null;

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
          heading={action.task.planId ? 'Supprimer la séance' : undefined}
          onCancel={close}
          onConfirm={async () => {
            await taskData.remove(action.task.id);
            edp.forgetPanelTask(action.task.id);
            close();
          }}
        >
          {action.task.planId
            ? `La séance du ${scheduledLabel(action.task, tz)} sera supprimée. Les autres séances du plan sont gardées.`
            : `« ${action.task.title} » sera supprimée définitivement. Un créneau déjà planifié reste dans votre agenda Google.`}
        </DeleteTaskPopUp>
      )}
      {action?.kind === 'revision' && (
        <RevisionPopUp
          // Plan créé ailleurs entre-temps : la fenêtre repart de ses séances.
          key={revision?.plan.id ?? 'new'}
          exam={action.exam}
          plan={revision?.plan ?? null}
          sessions={revision?.sessions ?? []}
          alreadyPlanned={action.alreadyPlanned}
          tz={tz}
          onClose={close}
          onSaved={(result) => {
            edp.applyRevision(result);
            if (revision || result.created) close();
            else open({ ...action, alreadyPlanned: true });
          }}
          onDelete={(plan) => open({ kind: 'delete-revision', plan })}
        />
      )}
      {action?.kind === 'delete-revision' && (
        <DeleteTaskPopUp
          heading="Supprimer le plan"
          onCancel={close}
          onConfirm={async () => {
            await taskData.removeRevision(action.plan.id);
            edp.forgetRevision(action.plan.id);
            close();
          }}
        >
          Toutes les séances de révision du contrôle de {action.plan.subject} seront supprimées,
          même celles déjà faites.
        </DeleteTaskPopUp>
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
