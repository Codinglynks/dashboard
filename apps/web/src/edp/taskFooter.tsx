/**
 * Rendus des points d'extension du pied de carte de `DetailedTask` d'EDP (cahier de texte) :
 *  - tâche du panel : Modifier, Supprimer, Planifier, à la place de « Contenu de séance » et « Fichiers » ;
 *  - devoir École Directe : « Tâche liée », qui crée une tâche affichée avec lui ;
 *  - contrôle : « Réviser », qui ouvre son plan de révision ; chaque séance du plan est une tâche.
 * Mêmes boutons que ceux d'EDP (`.task-footer-button`, icônes d'EDP).
 */
import { homeworkRef } from '@panel/shared';
import type { RevisionPlan, Task } from '@panel/shared';
import { schoolSource } from './data';
import { useState, type MouseEvent, type ReactNode } from 'react';
import { ClockIcon, EditIcon, PlusIcon, RefreshIcon, TrashIcon } from './components';
import { useEdp } from './EdpProvider';
import type { LinkedHomework, TaskRenderers } from './EdpProvider';
import { fmtDayLong, todayStr } from '../format';
import { calendarGaps, revisionOf, scheduledLabel } from './tasks-adapter';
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

/** Contrôle d'un plan enregistré, pour rouvrir la fenêtre « Réviser ». */
export const examOf = (plan: RevisionPlan): LinkedHomework => ({
  ref: plan.homeworkRef,
  date: plan.examDate,
  subject: plan.subject,
});

function PanelTaskFooter({ item }: { item: PanelTaskItem }) {
  const edp = useEdp();
  // Tâche à jour (le cache de l'élément peut précéder la dernière modification).
  const task = edp.panelTasks?.find((t) => t.id === item.panelTask.id) ?? item.panelTask;
  const done = task.status === 'done';
  const plan = task.planId && edp.revisionPlans.find((p) => p.id === task.planId);
  return (
    <>
      <FooterButton
        icon={<EditIcon className="plan-icon" />}
        onClick={() =>
          edp.openTaskAction(
            plan ? { kind: 'revision', exam: examOf(plan) } : { kind: 'edit', task },
          )
        }
      >
        {plan && edp.examChanges.has(plan.id) ? 'Adapter le plan' : 'Modifier'}
      </FooterButton>
      <FooterButton
        className="panel-task-delete"
        icon={<TrashIcon className="plan-icon" />}
        onClick={() => edp.openTaskAction({ kind: 'delete', task })}
      >
        Supprimer
      </FooterButton>
      {edp.canPlanHomework && !plan && task.calendarEventId && (
        <UnscheduleButton taskId={task.id} />
      )}
      {edp.canPlanHomework && !plan && !task.calendarEventId && (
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

/** « 1 séance sur 3 faite » */
function progressLabel(sessions: Task[]): string {
  const done = sessions.filter((t) => t.status === 'done').length;
  return `${done} séance${done > 1 ? 's' : ''} sur ${sessions.length} faite${done > 1 ? 's' : ''}`;
}

/** Nouvel envoi à Google Agenda ; s'il échoue encore, la fenêtre dit quelles séances manquent. */
function RetryCalendarButton({ exam, planId }: { exam: LinkedHomework; planId?: string }) {
  const edp = useEdp();
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    const error = await (planId ? edp.sendRevision(planId) : edp.syncRevisions(true)).catch(
      (err: unknown) => (err instanceof Error ? err.message : String(err)),
    );
    setBusy(false);
    if (error) edp.openTaskAction({ kind: 'revision-calendar', exam, error });
  };
  return (
    <FooterButton
      icon={<RefreshIcon className="plan-icon" />}
      disabled={busy}
      onClick={() => void retry()}
    >
      Réessayer
    </FooterButton>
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
  // Plan d'un contrôle déplacé ici : il porte encore l'ancienne date, ou un autre devoir.
  const [movedPlanId] =
    [...edp.examChanges].find(([, c]) => c.kind === 'moved' && c.exam.ref === ref) ?? [];
  const movedPlan = edp.revisionPlans.find((p) => p.id === movedPlanId);
  const revision = isInterrogation
    ? revisionOf(movedPlan?.homeworkRef ?? ref, edp.revisionPlans, edp.panelTasks)
    : null;
  const linkedTo = { ref, date: day, subject: homework.subject };
  const exam = movedPlan ? examOf(movedPlan) : linkedTo;
  const gaps = isInterrogation
    ? calendarGaps(exam.ref, revision?.sessions ?? [], edp.revisionRemovals)
    : null;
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
      {revision && (
        <span className="add-date panel-homework-event">
          Révisions : {progressLabel(revision.sessions)}
        </span>
      )}
      {movedPlan && (
        <span className="add-date panel-homework-event">
          Plan prévu pour le {fmtDayLong(movedPlan.examDate)}
        </span>
      )}
      {gaps && (
        <>
          <span className="add-date panel-homework-event">Google Agenda n’est pas à jour</span>
          <RetryCalendarButton exam={exam} planId={revision?.plan.id} />
        </>
      )}
      <FooterButton
        className="panel-linked-task-button"
        icon={<PlusIcon className="plan-icon panel-plus-icon" />}
        disabled={isInterrogation && !revision && day <= todayStr(edp.timezone)}
        onClick={() =>
          edp.openTaskAction(
            isInterrogation ? { kind: 'revision', exam } : { kind: 'create', linkedTo },
          )
        }
      >
        {movedPlan ? 'Adapter le plan' : isInterrogation ? 'Réviser' : 'Tâche liée'}
      </FooterButton>
    </>
  );
}

export const taskRenderers: TaskRenderers = {
  panelTaskFooter: (item) => <PanelTaskFooter item={item} />,
  homeworkFooterExtra: (homework, day) => <HomeworkFooterExtra homework={homework} day={day} />,
};
