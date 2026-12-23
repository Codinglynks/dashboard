/**
 * Séances que Google Agenda n'a pas reçues : lesquelles, et « Réessayer ». Affiché dans la fenêtre « Réviser » et,
 * après un échec, dans une petite fenêtre comme « Action impossible ».
 */
import { Button } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import type { LinkedHomework } from '../../edp/EdpProvider';
import { calendarGaps, revisionOf } from '../../edp/tasks-adapter';
import { fmtDateTime } from '../../format';
import { PanelModal, useAction } from '../ui';

const plural = (n: number) => (n > 1 ? 's' : '');

/** Dans la fenêtre « Réviser », rien ne s'affiche si Google Agenda est à jour. */
export function CalendarNotice({
  exam,
  error,
  tz,
  onClose,
}: {
  exam: LinkedHomework;
  /** Motif du dernier échec. */
  error?: string | null;
  tz: string;
  /** Fenêtre à part : « Fermer », et fermeture dès que tout est passé. */
  onClose?: () => void;
}) {
  const edp = useEdp();
  const action = useAction();
  const revision = revisionOf(exam.ref, edp.revisionPlans, edp.panelTasks);
  const sessions = revision?.sessions ?? [];
  const gaps = calendarGaps(exam.ref, sessions, edp.revisionRemovals);
  // Plan créé sans Google Agenda : il n'y va que si on le demande.
  const absent =
    edp.canPlanHomework &&
    sessions.some((t) => t.status !== 'done') &&
    sessions.every((t) => !t.calendarState);
  if (!gaps && !absent && !onClose) return null;

  const dates = (starts: Array<string | null>) =>
    `${starts.map((start) => fmtDateTime(start!, tz)).join(' ; ')}.`;
  const added = sessions.length - (gaps?.missing.length ?? 0);
  const send = () =>
    action.run(async () => {
      const failure = revision
        ? await edp.sendRevision(revision.plan.id)
        : await edp.syncRevisions(true);
      if (failure) throw new Error(failure);
      onClose?.();
    });
  const message = action.error ?? error;
  const sendButton = (gaps || absent) && (
    <Button
      state={action.busy ? 'submitting' : ''}
      disabled={action.busy}
      onClick={() => void send()}
    >
      {gaps ? 'Réessayer' : 'Ajouter à Google Agenda'}
    </Button>
  );
  return (
    <div className="panel-revision-calendar">
      {!gaps && <p>{absent ? 'Ce plan n’est pas dans Google Agenda.' : 'Tout est à jour.'}</p>}
      {gaps && gaps.missing.length > 0 && (
        <p>
          {added === 0
            ? 'Aucune séance ajoutée à Google Agenda.'
            : `${added} séance${plural(added)} sur ${sessions.length} ajoutée${plural(added)} à Google Agenda.`}{' '}
          Il manque : {dates(gaps.missing.map((t) => t.scheduledStart))}
        </p>
      )}
      {gaps && gaps.outdated.length > 0 && (
        <p>
          Google Agenda n’est pas à jour pour : {dates(gaps.outdated.map((t) => t.scheduledStart))}
        </p>
      )}
      {gaps && gaps.removals.length > 0 && (
        <p>
          Supprimée{plural(gaps.removals.length)}, mais encore dans Google Agenda :{' '}
          {dates(gaps.removals.map((r) => r.start))}
        </p>
      )}
      {gaps && message && <p className="panel-form-error">{message}</p>}
      {onClose ? (
        <div className="panel-pop-up-buttons">
          <Button onClick={onClose}>Fermer</Button>
          {sendButton}
        </div>
      ) : (
        sendButton
      )}
    </div>
  );
}

export function CalendarPopUp({
  exam,
  error,
  tz,
  onClose,
}: {
  exam: LinkedHomework;
  error: string | null;
  tz: string;
  onClose: () => void;
}) {
  return (
    <PanelModal className="panel-revision-calendar-pop-up" onClose={onClose}>
      <h2>Google Agenda</h2>
      <CalendarNotice exam={exam} error={error} tz={tz} onClose={onClose} />
    </PanelModal>
  );
}
