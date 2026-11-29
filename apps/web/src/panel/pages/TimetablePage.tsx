/**
 * Emploi du temps (`/timetable`) et Agenda (`/agenda`) : emploi du temps d'EDP (cours École Directe) avec, en
 * surcouche, les événements Google Calendar, les créneaux libres et les tâches planifiées
 * (`/api/dashboard/week`). Chaque couche peut être affichée ou masquée (préférence gardée localement).
 */
import { useCallback, useMemo, useState } from 'react';
import type { ComponentType } from 'react';
import type { CalendarEvent, Task, WeekView } from '@panel/shared';
import { api } from '../../api';
import { useEdp } from '../../edp/EdpProvider';
import { localIsoDate } from '../../edp/data';
import { BottomSheet, Button } from '../../edp/components';
import VTimetable from '../../vendor/edp/components/app/Timetable/Timetable';
import { fmtDateTime, fmtTime } from '../../format';
import { useIntegrations } from '../AppShell';
import { useAction } from '../ui';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Timetable = VTimetable as ComponentType<any>;

type Layer = 'courses' | 'event' | 'slot' | 'task';
type Layers = Record<Layer, boolean>;

const DEFAULT_LAYERS: Record<'timetable' | 'agenda', Layers> = {
  timetable: { courses: true, event: true, slot: false, task: true },
  agenda: { courses: true, event: true, slot: true, task: true },
};

const LAYER_LABELS: Record<Layer, string> = {
  courses: 'Cours',
  event: 'Agenda Google',
  slot: 'Créneaux libres',
  task: 'Tâches planifiées',
};

interface OverlayItem {
  id: string;
  kind: 'event' | 'slot' | 'task';
  title: string;
  start: Date;
  end: Date;
  event?: CalendarEvent;
  task?: Task;
}

function readLayers(view: 'timetable' | 'agenda'): Layers {
  try {
    const raw = localStorage.getItem(`panel:layers:${view}`);
    return raw
      ? { ...DEFAULT_LAYERS[view], ...(JSON.parse(raw) as Partial<Layers>) }
      : DEFAULT_LAYERS[view];
  } catch {
    return DEFAULT_LAYERS[view];
  }
}

function writeLayers(view: 'timetable' | 'agenda', layers: Layers): void {
  try {
    localStorage.setItem(`panel:layers:${view}`, JSON.stringify(layers));
  } catch {
    /* stockage indisponible */
  }
}

export function TimetablePage({ view }: { view: 'timetable' | 'agenda' }) {
  const edp = useEdp();
  const { ed, google } = useIntegrations();
  const edLinked = Boolean(ed?.linked);
  const googleCalendar = Boolean(google?.enabled && google.features.calendar);
  const [layers, setLayers] = useState<Layers>(() => readLayers(view));
  const [week, setWeek] = useState<WeekView | null>(null);
  const [weekError, setWeekError] = useState<string | null>(null);
  const [weekStart, setWeekStart] = useState<string | null>(null);
  const [selected, setSelected] = useState<OverlayItem | null>(null);
  const action = useAction();

  const loadWeek = useCallback(async (start: string) => {
    try {
      setWeek(await api.get<WeekView>(`/api/dashboard/week?start=${start}`));
      setWeekError(null);
    } catch (err) {
      setWeekError(err instanceof Error ? err.message : 'Agenda indisponible');
    }
  }, []);

  const onPeriodChange = useCallback(
    (start: Date) => {
      const iso = localIsoDate(start);
      setWeekStart(iso);
      void loadWeek(iso);
    },
    [loadWeek],
  );

  const toggle = (layer: Layer) => {
    const next = { ...layers, [layer]: !layers[layer] };
    setLayers(next);
    writeLayers(view, next);
  };

  const overlayItems = useMemo<OverlayItem[]>(() => {
    if (!week) return [];
    const items: OverlayItem[] = [];
    const eventTaskIds = new Set<string>();
    if (week.events.ok) {
      for (const e of week.events.data) {
        if (e.allDay) continue;
        if (e.taskId) eventTaskIds.add(e.taskId);
        const kind = e.taskId ? 'task' : 'event';
        if (!layers[kind]) continue;
        items.push({
          id: e.id,
          kind,
          title: e.title,
          start: new Date(e.start),
          end: new Date(e.end),
          event: e,
        });
      }
    }
    if (layers.task) {
      for (const t of week.scheduledTasks) {
        if (!t.scheduledStart || !t.scheduledEnd || eventTaskIds.has(t.id)) continue;
        items.push({
          id: t.id,
          kind: 'task',
          title: t.title,
          start: new Date(t.scheduledStart),
          end: new Date(t.scheduledEnd),
          task: t,
        });
      }
    }
    if (layers.slot && week.freeSlots.ok) {
      for (const s of week.freeSlots.data) {
        items.push({
          id: s.start,
          kind: 'slot',
          title: 'Créneau libre',
          start: new Date(s.start),
          end: new Date(s.end),
        });
      }
    }
    return items;
  }, [week, layers]);

  const available: Layer[] = [
    ...(edLinked ? (['courses'] as const) : []),
    ...(googleCalendar ? (['event'] as const) : []),
    'slot',
    'task',
  ];

  const layerControls = (
    <div className="timetable-layer-toggles" role="group" aria-label="Couches affichées">
      {available.map((layer) => (
        <button
          type="button"
          key={layer}
          aria-pressed={layers[layer]}
          onClick={() => toggle(layer)}
          title={
            layers[layer] ? `Masquer : ${LAYER_LABELS[layer]}` : `Afficher : ${LAYER_LABELS[layer]}`
          }
        >
          <span
            className={`layer-swatch ${layer === 'courses' ? 'courses' : layer}`}
            aria-hidden="true"
          />
          {LAYER_LABELS[layer]}
        </button>
      ))}
    </div>
  );

  const taskOf = (item: OverlayItem) =>
    item.task ?? week?.scheduledTasks.find((t) => t.id === item.event?.taskId) ?? null;
  const tz = week?.timezone ?? 'Europe/Paris';

  return (
    <>
      <Timetable
        isLoggedIn={edp.isLoggedIn}
        activeAccount={edp.activeAccount}
        fetchTimetable={edp.fetchTimetable}
        fetchCoursework={edp.fetchTimetableCoursework}
        edEnabled={edLinked && layers.courses}
        overlayItems={overlayItems}
        layerControls={layerControls}
        onPeriodChange={onPeriodChange}
        onOverlaySelect={setSelected}
        title={view === 'agenda' ? 'Agenda' : 'Emploi du temps'}
      />
      {weekError && (
        <p className="panel-floating-error" role="alert">
          Agenda : {weekError}{' '}
          <button type="button" onClick={() => weekStart && void loadWeek(weekStart)}>
            Réessayer
          </button>
        </p>
      )}
      {selected && (
        <BottomSheet
          heading={selected.title}
          onClose={() => setSelected(null)}
          firstResizingBreakpoint={1}
        >
          <article className="course-details panel-overlay-details">
            <div className={`course-status-card panel-overlay-card ${selected.kind}`}>
              <span>{selected.kind === 'task' ? 'Tâche planifiée' : 'Agenda Google'}</span>
              <strong>{fmtDateTime(selected.start.toISOString(), tz)}</strong>
              <p>
                {fmtTime(selected.start.toISOString(), tz)} –{' '}
                {fmtTime(selected.end.toISOString(), tz)}
              </p>
            </div>
            <dl>
              {selected.event?.location && (
                <div>
                  <dt>Lieu</dt>
                  <dd>{selected.event.location}</dd>
                </div>
              )}
              {taskOf(selected)?.description && (
                <div>
                  <dt>Description</dt>
                  <dd>{taskOf(selected)?.description}</dd>
                </div>
              )}
            </dl>
            {action.error && <p className="panel-form-error">{action.error}</p>}
            <div className="panel-pop-up-buttons">
              {selected.event?.htmlLink && (
                <a
                  className="button"
                  href={selected.event.htmlLink}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Ouvrir dans Google Agenda
                </a>
              )}
              {selected.kind === 'task' && (selected.task?.id ?? selected.event?.taskId) && (
                <Button
                  state={action.busy ? 'submitting' : ''}
                  disabled={action.busy}
                  onClick={() =>
                    void action.run(async () => {
                      await api.del(
                        `/api/calendar/schedule/${selected.task?.id ?? selected.event?.taskId}`,
                      );
                      setSelected(null);
                      if (weekStart) await loadWeek(weekStart);
                    })
                  }
                >
                  Retirer de l’agenda
                </Button>
              )}
            </div>
          </article>
        </BottomSheet>
      )}
    </>
  );
}
