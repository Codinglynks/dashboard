/**
 * Cahier de texte (`/homeworks`) et Tâches (`/tasks`) : page Homeworks d'EDP (devoirs École Directe,
 * contenus de séance, « effectué ») avec les tâches du panel dans la même interface.
 *
 * Un devoir École Directe et la tâche importée par la synchronisation sont la même chose (source
 * `ecoledirecte`, `sourceRef = {élève}:{idDevoir}`) : « Planifier » sur un devoir utilise cette tâche
 * (créée par une synchronisation si besoin), et « effectué » met à jour École Directe et la tâche.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import type { Task } from '@panel/shared';
import { api, errorMessage } from '../../api';
import { useEdp } from '../../edp/EdpProvider';
import type { PlannableHomework } from '../../edp/EdpProvider';
import { edData } from '../../edp/data';
import { Window, WindowContent, WindowHeader } from '../../edp/components';
import VHomeworks from '../../vendor/edp/components/app/Homeworks/Homeworks';
import { useIntegrations } from '../AppShell';
import { PlanPopUp } from '../tasks/PlanPopUp';
import { TaskEditor } from '../tasks/TaskEditor';
import { SuggestionsWindow, TasksWindow } from '../tasks/TaskWindows';
import { PanelNotice, useLoad } from '../ui';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Homeworks = VHomeworks as ComponentType<any>;

export function HomeworksPage({ view }: { view: 'homeworks' | 'tasks' }) {
  const edp = useEdp();
  const { ed, google, config } = useIntegrations();
  const tasks = useLoad(() => api.get<{ tasks: Task[] }>('/api/tasks'));
  const settings = useLoad(() => api.get<{ timezone: string }>('/api/settings'));
  const tz = settings.data?.timezone ?? 'Europe/Paris';
  const reloadTasks = tasks.reload;
  const canPlan = Boolean(google?.enabled && google.features.calendar && !google.needsReauth);
  const edLinked = Boolean(ed?.linked);
  const [editing, setEditing] = useState<Task | null | undefined>(undefined);
  const [planning, setPlanning] = useState<Task | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  const syncEd = useCallback(async () => {
    const r = await edData.sync();
    await reloadTasks();
    return `École Directe synchronisé : ${r.homework} devoir(s), ${r.grades} note(s).`;
  }, [reloadTasks]);

  // Bouton « Planifier » du cahier de texte d'EDP : retrouve la tâche importée correspondant au devoir.
  const { setPlanHomeworkHandler } = edp;
  const studentId = ed?.selectedStudentId;
  const tasksData = tasks.data;
  const setTasksData = tasks.setData;
  useEffect(() => {
    if (!canPlan || !studentId) {
      setPlanHomeworkHandler(null);
      return;
    }
    setPlanHomeworkHandler((homework: PlannableHomework) => {
      const ref = `${studentId}:${homework.id}`;
      const find = (list: Task[] | undefined) =>
        list?.find((t) => t.source === 'ecoledirecte' && t.sourceRef === ref);
      const found = find(tasksData?.tasks);
      if (found) {
        setPlanning(found);
        return;
      }
      // Devoir pas encore importé : une synchronisation crée la tâche, puis on la planifie.
      setPlanError(null);
      void edData
        .sync()
        .then(() => api.get<{ tasks: Task[] }>('/api/tasks'))
        .then((res) => {
          setTasksData(res);
          const created = find(res.tasks);
          if (created) setPlanning(created);
          else setPlanError('Ce devoir n’a pas encore été importé depuis École Directe.');
        })
        .catch((err) => setPlanError(errorMessage(err)));
    });
    return () => setPlanHomeworkHandler(null);
  }, [canPlan, studentId, tasksData, setPlanHomeworkHandler, setTasksData]);

  const actions = { tz, canPlan, onEdit: setEditing, onPlan: setPlanning };

  const panelWindows = (
    <>
      <TasksWindow
        tasks={tasks}
        actions={actions}
        includeHomework={view === 'tasks' || !edLinked}
        edLinked={edLinked}
        onSyncEd={syncEd}
        growthFactor={2}
      />
      {(view === 'tasks' || !edLinked) && (
        <SuggestionsWindow tasks={tasks} tz={tz} canPlan={canPlan} />
      )}
      {planError && (
        <Window className="panel-window">
          <WindowContent>
            <p className="panel-form-error">{planError}</p>
          </WindowContent>
        </Window>
      )}
    </>
  );

  const edPlaceholder =
    view === 'tasks' ? null : (
      <Window className="panel-window" growthFactor={2.2}>
        <WindowHeader>
          <h2>Cahier de texte</h2>
        </WindowHeader>
        <WindowContent>
          <PanelNotice
            title="École Directe n’est pas rattaché"
            to="../settings#connexions"
            linkLabel={config.edServerEnabled ? 'Rattacher École Directe' : 'Voir les paramètres'}
          >
            Le cahier de texte apparaîtra ici une fois École Directe rattaché. Vos tâches restent
            disponibles.
          </PanelNotice>
        </WindowContent>
      </Window>
    );

  return (
    <>
      <Homeworks
        isLoggedIn={edp.isLoggedIn}
        activeAccount={edp.activeAccount}
        fetchHomeworks={edp.fetchHomeworks}
        edEnabled={edLinked}
        view={view}
        panelWindows={panelWindows}
        edPlaceholder={edPlaceholder}
      />
      {editing !== undefined && (
        <TaskEditor
          task={editing}
          tz={tz}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void tasks.reload();
          }}
        />
      )}
      {planning && (
        <PlanPopUp
          task={planning}
          tz={tz}
          onClose={() => setPlanning(null)}
          onScheduled={() => {
            setPlanning(null);
            void tasks.reload();
          }}
        />
      )}
    </>
  );
}
