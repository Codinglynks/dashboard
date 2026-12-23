/**
 * Planification automatique (Agenda) : créneaux proposés sur 7 jours pour les tâches ouvertes qui ont une
 * durée estimée (`/api/calendar/suggestions`), à accepter un par un (`POST /api/calendar/schedule`).
 * Fenêtre PopUp d'EDP, variante large.
 */
import { useState } from 'react';
import type { CoursesIssue, Suggestion } from '@panel/shared';
import { api } from '../../api';
import { Button } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { fmtDateTime, fmtTime } from '../../format';
import { PanelEmpty, PanelModal, useAction } from '../ui';
import { CoursesNotice } from './CoursesNotice';

const REASONS: Record<string, string> = {
  too_long: 'trop longue pour les créneaux disponibles',
  no_slot: 'aucun créneau libre',
  no_slot_before_due: 'aucun créneau avant l’échéance',
};

interface SuggestResponse {
  suggestions: Suggestion[];
  unplanned: { taskId: string; reason: string }[];
  coursesIssue: CoursesIssue | null;
}

export function SuggestionsPopUp({
  onClose,
  onScheduled,
}: {
  onClose: () => void;
  onScheduled: () => void;
}) {
  const edp = useEdp();
  const tz = edp.timezone;
  const [result, setResult] = useState<SuggestResponse | null>(null);
  const action = useAction();
  const byId = new Map((edp.panelTasks ?? []).map((t) => [t.id, t]));

  return (
    <PanelModal className="panel-suggestions-pop-up" wide onClose={onClose}>
      <h2>Planification</h2>
      <p className="panel-muted">
        Proposition de créneaux pour les tâches ouvertes qui ont une durée estimée, sur les 7
        prochains jours.
      </p>
      <Button
        state={action.busy ? 'submitting' : ''}
        disabled={action.busy}
        onClick={() =>
          void action.run(async () =>
            setResult(await api.get<SuggestResponse>('/api/calendar/suggestions?days=7')),
          )
        }
      >
        Proposer des créneaux
      </Button>
      {action.error && <p className="panel-form-error">{action.error}</p>}
      <CoursesNotice issue={result?.coursesIssue} tz={tz} />
      {result && result.suggestions.length === 0 && result.unplanned.length === 0 && (
        <PanelEmpty>Rien à planifier : ajoutez une durée estimée à vos tâches.</PanelEmpty>
      )}
      {result && result.suggestions.length > 0 && (
        <ul className="panel-task-list">
          {result.suggestions.map((s) => (
            <li key={s.taskId} className="panel-task panel-card-row">
              <div className="panel-card-row-text">
                <h4>{s.title}</h4>
                <span className="add-date">
                  {fmtDateTime(s.start, tz)} – {fmtTime(s.end, tz)}
                </span>
              </div>
              <Button
                onClick={() =>
                  void action.run(async () => {
                    await api.post('/api/calendar/schedule', {
                      taskId: s.taskId,
                      start: s.start,
                      end: s.end,
                    });
                    setResult(
                      (r) =>
                        r && {
                          ...r,
                          suggestions: r.suggestions.filter((x) => x.taskId !== s.taskId),
                        },
                    );
                    await edp.reloadPanelTasks();
                    onScheduled();
                  })
                }
              >
                Accepter
              </Button>
            </li>
          ))}
        </ul>
      )}
      {result && result.unplanned.length > 0 && (
        <ul className="panel-task-list">
          {result.unplanned.map((u) => (
            <li key={u.taskId} className="panel-task detailed-task">
              <h4>{byId.get(u.taskId)?.title ?? 'Tâche'}</h4>
              <span className="add-date">Non planifiée : {REASONS[u.reason] ?? u.reason}</span>
            </li>
          ))}
        </ul>
      )}
    </PanelModal>
  );
}
