/**
 * Fenêtres « Tâches » et « Planification » du panel, dans le style du cahier de texte d'EDP.
 *  - Tâches : onglets À faire / Planifiées / Terminées, case « Effectuée », priorité, durée, échéance,
 *    planification dans un créneau libre (Google Calendar), modification, suppression.
 *  - Planification : suggestions automatiques de créneaux pour les tâches ouvertes (`/api/calendar/suggestions`).
 * Sur la page Cahier de texte, les devoirs École Directe ne sont pas répétés ici (ils sont dans le cahier
 * de texte, avec leur bouton « Planifier ») : c'est la même tâche importée, jamais un doublon.
 */
import { useMemo, useState } from 'react';
import type { Suggestion, Task } from '@panel/shared';
import { api } from '../../api';
import { Button, CheckBox, Tabs, Window, WindowHeader } from '../../edp/components';
import { fmtDateTime, fmtDuration, fmtTime, PRIORITY_LABEL, relativeDue } from '../../format';
import {
  PanelEmpty,
  PanelError,
  PanelLoading,
  PanelToolbar,
  PanelWindowBody,
  useAction,
} from '../ui';
import type { Loaded } from '../ui';

const SOURCE_LABEL = { manual: 'Manuelle', ecoledirecte: 'École Directe', gmail: 'Gmail' } as const;
const PRIORITY_ORDER = { urgent: 0, high: 1, normal: 2, low: 3 } as const;
const TABS = ['todo', 'scheduled', 'done'] as const;
type Tab = (typeof TABS)[number];

const REASONS: Record<string, string> = {
  too_long: 'trop longue pour les créneaux disponibles',
  no_slot: 'aucun créneau libre',
  no_slot_before_due: 'aucun créneau avant l’échéance',
};

export interface TaskActions {
  tz: string;
  canPlan: boolean;
  onEdit: (task: Task | null) => void;
  onPlan: (task: Task) => void;
}

function sortTasks(list: Task[]): Task[] {
  return [...list].sort(
    (a, b) =>
      PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
      (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999'),
  );
}

function TaskItem({
  task,
  actions,
  onChange,
}: {
  task: Task;
  actions: TaskActions;
  onChange: () => Promise<void>;
}) {
  const action = useAction();
  const done = task.status === 'done';
  const due = relativeDue(task.dueAt, actions.tz);

  const patch = (body: Record<string, unknown>) =>
    action.run(async () => {
      await api.patch(`/api/tasks/${task.id}`, body);
      await onChange();
    });

  return (
    <li className={`panel-task detailed-task${done ? ' done' : ''}`}>
      <div className="task-header">
        <CheckBox
          id={`panel-task-${task.id}`}
          label={done ? 'Effectuée' : 'À faire'}
          checked={done}
          onChange={() => void patch({ status: done ? 'todo' : 'done' })}
        />
        <h4>{task.title}</h4>
      </div>
      <div className="task-subtitle">
        <span className={`add-date${due?.overdue && !done ? ' is-overdue' : ''}`}>
          {[
            SOURCE_LABEL[task.source],
            due ? `Échéance : ${due.label}` : null,
            task.estimatedMinutes ? fmtDuration(task.estimatedMinutes) : null,
            task.status === 'in_progress' ? 'En cours' : null,
          ]
            .filter(Boolean)
            .join(' • ')}
        </span>
        <span className={`panel-priority panel-priority-${task.priority}`}>
          {PRIORITY_LABEL[task.priority]}
        </span>
      </div>
      {task.description && <p className="task-content panel-task-text">{task.description}</p>}
      {task.scheduledStart && task.scheduledEnd && (
        <p className="task-content panel-task-text panel-task-scheduled">
          Planifiée le {fmtDateTime(task.scheduledStart, actions.tz)} –{' '}
          {fmtTime(task.scheduledEnd, actions.tz)}
        </p>
      )}
      {action.error && <p className="panel-form-error">{action.error}</p>}
      <div className="task-footer">
        {actions.canPlan && !done && !task.scheduledStart && (
          <button type="button" className="task-footer-button" onClick={() => actions.onPlan(task)}>
            Planifier
          </button>
        )}
        {task.scheduledStart && (
          <button
            type="button"
            className="task-footer-button"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await api.del(`/api/calendar/schedule/${task.id}`);
                await onChange();
              })
            }
          >
            Retirer de l’agenda
          </button>
        )}
        <button type="button" className="task-footer-button" onClick={() => actions.onEdit(task)}>
          Modifier
        </button>
        {task.source !== 'ecoledirecte' && (
          <button
            type="button"
            className="task-footer-button panel-danger"
            disabled={action.busy}
            onClick={() => {
              if (!window.confirm(`Supprimer « ${task.title} » ?`)) return;
              void action.run(async () => {
                await api.del(`/api/tasks/${task.id}`);
                await onChange();
              });
            }}
          >
            Supprimer
          </button>
        )}
      </div>
    </li>
  );
}

export function TasksWindow({
  tasks,
  actions,
  includeHomework,
  edLinked,
  onSyncEd,
  growthFactor,
}: {
  tasks: Loaded<{ tasks: Task[] }>;
  actions: TaskActions;
  /** Vrai sur la page Tâches (le cahier de texte n'y est pas affiché). */
  includeHomework: boolean;
  edLinked: boolean;
  onSyncEd: () => Promise<string | null>;
  growthFactor?: number;
}) {
  const [tab, setTab] = useState<Tab>('todo');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const sync = useAction();
  const all = useMemo(
    () => (tasks.data?.tasks ?? []).filter((t) => includeHomework || t.source !== 'ecoledirecte'),
    [tasks.data, includeHomework],
  );
  const lists: Record<Tab, Task[]> = {
    todo: sortTasks(all.filter((t) => t.status !== 'done' && !t.scheduledStart)),
    scheduled: [...all.filter((t) => t.status !== 'done' && t.scheduledStart)].sort((a, b) =>
      (a.scheduledStart ?? '').localeCompare(b.scheduledStart ?? ''),
    ),
    done: all.filter((t) => t.status === 'done'),
  };

  return (
    <Window className="panel-tasks-window panel-window" growthFactor={growthFactor}>
      <WindowHeader>
        <h2>Tâches</h2>
      </WindowHeader>
      <PanelWindowBody>
        <PanelToolbar
          tabs={
            <Tabs
              tabs={[...TABS]}
              displayedTabs={[
                `À faire (${lists.todo.length})`,
                `Planifiées (${lists.scheduled.length})`,
                `Terminées (${lists.done.length})`,
              ]}
              selected={tab}
              fieldsetName="panel-task-tabs"
              onChange={(v: Tab) => setTab(v)}
            />
          }
          actions={
            <>
              <Button onClick={() => actions.onEdit(null)}>+ Nouvelle tâche</Button>
              {edLinked && (
                <Button
                  state={sync.busy ? 'submitting' : ''}
                  disabled={sync.busy}
                  onClick={() =>
                    void sync.run(async () => {
                      setSyncMessage(await onSyncEd());
                    })
                  }
                >
                  Synchroniser École Directe
                </Button>
              )}
            </>
          }
        />
        {(syncMessage || sync.error) && (
          <p className={sync.error ? 'panel-form-error' : 'panel-muted'} role="status">
            {sync.error ?? syncMessage}
          </p>
        )}
        {tasks.loading && !tasks.data ? (
          <PanelLoading />
        ) : tasks.error ? (
          <PanelError error={tasks.error} onRetry={() => void tasks.reload()} />
        ) : lists[tab].length === 0 ? (
          <PanelEmpty>
            {tab === 'todo'
              ? 'Aucune tâche à faire. Ajoutez-en une ou transformez un mail en tâche.'
              : tab === 'scheduled'
                ? 'Aucune tâche planifiée.'
                : 'Aucune tâche terminée.'}
          </PanelEmpty>
        ) : (
          <ul className="panel-task-list">
            {lists[tab].map((t) => (
              <TaskItem key={t.id} task={t} actions={actions} onChange={tasks.reload} />
            ))}
          </ul>
        )}
      </PanelWindowBody>
    </Window>
  );
}

interface SuggestResponse {
  suggestions: Suggestion[];
  unplanned: { taskId: string; reason: string }[];
}

export function SuggestionsWindow({
  tasks,
  tz,
  canPlan,
}: {
  tasks: Loaded<{ tasks: Task[] }>;
  tz: string;
  canPlan: boolean;
}) {
  const [result, setResult] = useState<SuggestResponse | null>(null);
  const action = useAction();
  const byId = new Map((tasks.data?.tasks ?? []).map((t) => [t.id, t]));

  return (
    <Window className="panel-window">
      <WindowHeader>
        <h2>Planification</h2>
      </WindowHeader>
      <PanelWindowBody>
        {!canPlan ? (
          <p className="panel-muted">
            Connectez Google Calendar dans les paramètres pour planifier vos tâches dans vos
            créneaux libres.
          </p>
        ) : (
          <>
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
            {result && result.suggestions.length === 0 && result.unplanned.length === 0 && (
              <PanelEmpty>Rien à planifier : ajoutez une durée estimée à vos tâches.</PanelEmpty>
            )}
            {result && result.suggestions.length > 0 && (
              <ul className="panel-task-list">
                {result.suggestions.map((s) => (
                  <li key={s.taskId} className="panel-task panel-suggestion">
                    <div className="panel-suggestion-text">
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
                          await tasks.reload();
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
                    <span className="add-date">
                      Non planifiée : {REASONS[u.reason] ?? u.reason}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </PanelWindowBody>
    </Window>
  );
}
