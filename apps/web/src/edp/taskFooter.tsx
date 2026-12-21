/**
 * Rendus des points d'extension du pied de carte de `DetailedTask` d'EDP (cahier de texte) :
 *  - tâche du panel : Modifier, Supprimer, Planifier, à la place de « Contenu de séance » et « Fichiers » ;
 *  - devoir École Directe : « Réviser » (contrôle) ou « Tâche liée », qui crée une tâche affichée avec lui.
 * Mêmes boutons que ceux d'EDP (`.task-footer-button`, icônes d'EDP).
 */
import { homeworkRef } from '@panel/shared';
import { schoolSource } from './data';
import type { MouseEvent, ReactNode } from 'react';
import { ClockIcon, EditIcon, PlusIcon, TrashIcon } from './components';
import { useEdp } from './EdpProvider';
import type { TaskRenderers } from './EdpProvider';
import { scheduledLabel } from './tasks-adapter';
import type { EdpHomeworkItem, PanelTaskItem } from './tasks-adapter';
import { taskData } from './tasks';

function FooterButton({
  icon,
  children,
  onClick,
  disabled = false,
  className = '',
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`task-footer-button ${className} ${disabled ? 'disabled' : ''}`}
      disabled={disabled}
      onClick={(e: MouseEvent) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {icon}
      {children}
    </button>
  );
}

/** « Retirer de l'agenda » : supprime l'événement Google et rend la tâche à nouveau planifiable. */
function UnscheduleButton({ taskId }: { taskId: string }) {
  const edp = useEdp();
  return (
    <FooterButton
      className="panel-unschedule-button"
      icon={<TrashIcon className="plan-icon" />}
      onClick={() =>
        void taskData
          .unschedule(taskId)
          .then(() => edp.reloadPanelTasks())
          .catch((err: unknown) =>
            edp.setTaskError(err instanceof Error ? err.message : String(err)),
          )
      }
    >
      Retirer de l’agenda
    </FooterButton>
  );
}

function PanelTaskFooter({ item }: { item: PanelTaskItem }) {
  const edp = useEdp();
  // Tâche à jour (le cache de l'élément peut précéder la dernière modification).
  const task = edp.panelTasks?.find((t) => t.id === item.panelTask.id) ?? item.panelTask;
  const done = task.status === 'done';
  return (
    <>
      <FooterButton
        icon={<EditIcon className="plan-icon" />}
        onClick={() => edp.openTaskAction({ kind: 'edit', task })}
      >
        Modifier
      </FooterButton>
      <FooterButton
        className="panel-task-delete"
        icon={<TrashIcon className="plan-icon" />}
        onClick={() => edp.openTaskAction({ kind: 'delete', task })}
      >
        Supprimer
      </FooterButton>
      {edp.canPlanHomework && task.calendarEventId && <UnscheduleButton taskId={task.id} />}
      {edp.canPlanHomework && !task.calendarEventId && (
        <FooterButton
          className="plan-homework-button"
          icon={<ClockIcon className="plan-icon" />}
          disabled={done}
          onClick={() => edp.openTaskAction({ kind: 'plan', task })}
        >
          Planifier
        </FooterButton>
      )}
    </>
  );
}

function HomeworkFooterExtra({ homework, day }: { homework: EdpHomeworkItem; day: string }) {
  const edp = useEdp();
  if (edp.studentId === null || typeof homework.id !== 'number' || homework.id <= 0) return null;
  const isInterrogation = Boolean(homework.isInterrogation);
  // Tâche dérivée (cachée dans le cahier) qui porte l'événement Google du devoir planifié.
  const ref = homeworkRef(edp.studentId, homework.id, schoolSource());
  const derived = edp.panelTasks?.find(
    (t) => t.source === 'ecoledirecte' && t.sourceRef === ref && t.calendarEventId,
  );
  return (
    <>
      {derived && (
        <>
          <span className="add-date panel-homework-event">
            Planifié : {scheduledLabel(derived, edp.timezone)}
          </span>
          <UnscheduleButton taskId={derived.id} />
        </>
      )}
      <FooterButton
        className="panel-linked-task-button"
        icon={<PlusIcon className="plan-icon panel-plus-icon" />}
        onClick={() =>
          edp.openTaskAction({
            kind: 'create',
            linkedTo: {
              ref: homeworkRef(edp.studentId!, homework.id, schoolSource()),
              date: day,
              subject: homework.subject,
              isInterrogation,
            },
          })
        }
      >
        {isInterrogation ? 'Réviser' : 'Tâche liée'}
      </FooterButton>
    </>
  );
}

export const taskRenderers: TaskRenderers = {
  panelTaskFooter: (item) => <PanelTaskFooter item={item} />,
  homeworkFooterExtra: (homework, day) => <HomeworkFooterExtra homework={homework} day={day} />,
};
