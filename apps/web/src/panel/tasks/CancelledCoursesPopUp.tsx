/**
 * Cours annulés encore présents dans Google Agenda : liste à vérifier, puis suppression un par un ou tous à la
 * fois (`POST /api/calendar/cancelled-courses/remove`). Même fenêtre que « Planification ».
 */
import type { CalendarEvent } from '@panel/shared';
import { api } from '../../api';
import { Button } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { fmtDateTime, fmtTime } from '../../format';
import { PanelModal, useAction } from '../ui';

export interface CancelledCourses {
  from: string;
  to: string;
  events: CalendarEvent[];
}

export function CancelledCoursesPopUp({
  courses,
  onClose,
  onRemoved,
}: {
  courses: CancelledCourses;
  onClose: () => void;
  onRemoved: (ids: string[]) => void;
}) {
  const tz = useEdp().timezone;
  const action = useAction();
  const remove = (eventIds: string[]) =>
    void action.run(async () => {
      const { removed } = await api.post<{ removed: string[] }>(
        '/api/calendar/cancelled-courses/remove',
        { from: courses.from, to: courses.to, eventIds },
      );
      onRemoved(removed);
    });

  return (
    <PanelModal className="panel-suggestions-pop-up" wide onClose={onClose}>
      <h2>Cours annulés</h2>
      <p className="panel-muted">
        Ces cours sont annulés mais figurent encore dans Google Agenda. Un événement supprimé reste
        30 jours dans la corbeille de Google.
      </p>
      {action.error && <p className="panel-form-error">{action.error}</p>}
      <ul className="panel-task-list">
        {courses.events.map((e) => (
          <li key={e.id} className="panel-task panel-card-row">
            <div className="panel-card-row-text">
              <h4>{e.title}</h4>
              <span className="add-date">
                {fmtDateTime(e.start, tz)} – {fmtTime(e.end, tz)}
              </span>
            </div>
            <Button
              className="panel-danger-button"
              disabled={action.busy}
              onClick={() => remove([e.id])}
            >
              Supprimer
            </Button>
          </li>
        ))}
      </ul>
      {courses.events.length > 1 && (
        <div className="panel-pop-up-buttons">
          <Button
            className="panel-danger-button"
            disabled={action.busy}
            onClick={() => remove(courses.events.slice(0, 20).map((e) => e.id))}
          >
            Tout supprimer
          </Button>
        </div>
      )}
    </PanelModal>
  );
}
