/**
 * Fenêtres d'action sur les tâches du Cahier de textes (création, modification, suppression,
 * planification) et le plan de révision d'un contrôle, ouvertes depuis les cartes d'EDP par `openTaskAction`. Montée une fois dans AppShell :
 * les mêmes actions marchent dans le Cahier de textes et dans le notebook de l'Accueil.
 */
import type { ReactNode } from 'react';
import { Button } from '../../edp/components';
import type { RevisionCalendar } from '@panel/shared';
import { useEdp, type LinkedHomework } from '../../edp/EdpProvider';
import { taskData } from '../../edp/tasks';
import { revisionOf, scheduledLabel } from '../../edp/tasks-adapter';
import { examOf } from '../../edp/taskFooter';
import { CalendarPopUp } from '../revision/CalendarPopUp';
import { ExamCancelledPopUp, RevisionPopUp } from '../revision/RevisionPopUp';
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
  /** Fin d'une action sur des séances : ferme, ou dit ce que Google Agenda n'a pas reçu. */
  const closeOrWarn = (exam: LinkedHomework, { removals, calendarError }: RevisionCalendar) => {
    edp.setRevisionRemovals(removals);
    open(calendarError ? { kind: 'revision-calendar', exam, error: calendarError } : null);
  };
  const revision =
    action?.kind === 'revision'
      ? revisionOf(action.exam.ref, edp.revisionPlans, edp.panelTasks)
      : null;
  const change = revision ? edp.examChanges.get(revision.plan.id) : undefined;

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
            const { task } = action;
            const result = await taskData.remove(task.id);
            edp.forgetPanelTask(task.id);
            if (!task.planId) return close();
            closeOrWarn(
              { ref: task.linkedRef!, date: task.linkedDate!, subject: task.linkedSubject! },
              result,
            );
          }}
        >
          {action.task.planId
            ? `La séance du ${scheduledLabel(action.task, tz)} sera supprimée${action.task.calendarState ? ', ainsi que son événement Google Agenda' : ''}. Les autres séances du plan sont gardées.`
            : `« ${action.task.title} » sera supprimée définitivement. Un créneau déjà planifié reste dans votre agenda Google.`}
        </DeleteTaskPopUp>
      )}
      {action?.kind === 'revision' && revision && change?.kind === 'cancelled' && (
        <ExamCancelledPopUp
          plan={revision.plan}
          change={change}
          onClose={close}
          onDelete={(plan) => open({ kind: 'delete-revision', plan })}
        />
      )}
      {action?.kind === 'revision' && change?.kind !== 'cancelled' && (
        <RevisionPopUp
          // Plan créé ailleurs entre-temps, ou contrôle déplacé : la fenêtre repart de ses séances.
          key={`${revision?.plan.id}${change?.key}`}
          exam={change?.exam ?? action.exam}
          change={change}
          plan={revision?.plan ?? null}
          sessions={revision?.sessions ?? []}
          alreadyPlanned={action.alreadyPlanned}
          tz={tz}
          onClose={close}
          onSaved={(result) => {
            edp.applyRevision(result);
            if (revision || result.created) closeOrWarn(change?.exam ?? action.exam, result);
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
            const result = await taskData.removeRevision(action.plan.id);
            edp.forgetRevision(action.plan.id);
            closeOrWarn(examOf(action.plan), result);
          }}
        >
          Toutes les séances de révision du contrôle de {action.plan.subject} seront supprimées,
          même celles déjà faites.
          {edp.panelTasks?.some((t) => t.planId === action.plan.id && t.calendarState) &&
            ' Leurs événements Google Agenda aussi ; les autres ne changent pas.'}
        </DeleteTaskPopUp>
      )}
      {action?.kind === 'revision-calendar' && (
        <CalendarPopUp exam={action.exam} error={action.error} tz={tz} onClose={close} />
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
