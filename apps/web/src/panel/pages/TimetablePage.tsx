/**
 * Agenda (`/agenda`, et `/timetable` qui y redirige) : seule vue de l'emploi du temps. Composant Timetable
 * d'EDP (couche « Cours » École Directe) avec, en surcouche, les événements Google Calendar et les tâches
 * planifiées (`/api/dashboard/week`), puis les créneaux libres (`/api/calendar/free-slots`, lus à part : ils
 * attendent l'emploi du temps). Chaque couche peut être affichée ou masquée (préférence gardée localement).
 */
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ComponentType } from 'react';
import type { CalendarEvent, FreeSlotsResponse, Task, WeekView } from '@panel/shared';
import { api, errorMessage } from '../../api';
import { useEdp } from '../../edp/EdpProvider';
import { localIsoDate } from '../../edp/data';
import { BottomSheet, Button } from '../../edp/components';
import VTimetable from '../../vendor/edp/components/app/Timetable/Timetable';
import { addDays, startOfLocalDay, zonedToUtcMs } from '@panel/shared';
import { dayOf, fmtDateTime, fmtTime, minutesInDay } from '../../format';
import { useIntegrations } from '../AppShell';
import { useAction, useLoad } from '../ui';
import { useRefreshHandler } from '../mobile/refresh';
import { toHHMM } from '../tasks/plan-time';
import { SuggestionsPopUp } from '../tasks/SuggestionsPopUp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Timetable = VTimetable as ComponentType<any>;

type Layer = 'courses' | 'event' | 'slot' | 'task';
type Layers = Record<Layer, boolean>;

const LAYERS_KEY = 'panel:layers:agenda';
/** Préférence de l'ancienne page « Emploi du temps », fusionnée dans l'Agenda. */
const LEGACY_LAYERS_KEY = 'panel:layers:timetable';

/**
 * Couches par défaut : cours, agenda Google et tâches planifiées. Les créneaux libres, qui remplissent le reste
 * de la journée, sont masqués par défaut quand un compte scolaire est rattaché, affichés sinon.
 */
function defaultLayers(edLinked: boolean): Layers {
  return { courses: true, event: true, slot: !edLinked, task: true };
}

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

/** Couches choisies explicitement (les autres suivent les valeurs par défaut). */
function readLayers(): Partial<Layers> {
  try {
    localStorage.removeItem(LEGACY_LAYERS_KEY);
    const raw = localStorage.getItem(LAYERS_KEY);
    return raw ? (JSON.parse(raw) as Partial<Layers>) : {};
  } catch {
    return {};
  }
}

function writeLayers(layers: Partial<Layers>): void {
  try {
    localStorage.setItem(LAYERS_KEY, JSON.stringify(layers));
  } catch {
    /* stockage indisponible */
  }
}

/** Déplacement d'un événement Google Agenda : nouveau jour et nouvelles heures. */
function MoveEventForm({
  item,
  eventId,
  tz,
  onMoved,
}: {
  item: OverlayItem;
  eventId: string;
  tz: string;
  onMoved: () => Promise<void>;
}) {
  const startIso = item.start.toISOString();
  const endIso = item.end.toISOString();
  const [date, setDate] = useState(dayOf(startIso, tz));
  const [from, setFrom] = useState(toHHMM(minutesInDay(startIso, tz)));
  const [to, setTo] = useState(toHHMM(minutesInDay(endIso, tz)));
  const move = useAction();
  const start = zonedToUtcMs(date, from, tz);
  const end = zonedToUtcMs(date, to, tz);
  const invalid = !date || !from || !to || end <= start;
  return (
    <form
      className="panel-move-event"
      onSubmit={(e) => {
        e.preventDefault();
        if (invalid) return;
        void move.run(async () => {
          await api.patch(`/api/calendar/events/${encodeURIComponent(eventId)}`, {
            start: new Date(start).toISOString(),
            end: new Date(end).toISOString(),
          });
          await onMoved();
        });
      }}
    >
      <h4>Déplacer</h4>
      <div className="panel-plan-duration">
        <input
          className="panel-input"
          type="date"
          aria-label="Jour"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        <input
          className="panel-input panel-time-input"
          type="time"
          step={300}
          aria-label="Début"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          required
        />
        <span>à</span>
        <input
          className="panel-input panel-time-input"
          type="time"
          step={300}
          aria-label="Fin"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          required
        />
      </div>
      {end <= start && <p className="panel-form-error">La fin doit suivre le début.</p>}
      {move.error && <p className="panel-form-error">{move.error}</p>}
      <Button
        buttonType="submit"
        disabled={invalid || move.busy}
        state={move.busy ? 'submitting' : ''}
      >
        Enregistrer le nouveau créneau
      </Button>
    </form>
  );
}

export function TimetablePage() {
  const edp = useEdp();
  const { ed, google } = useIntegrations();
  const edLinked = Boolean(ed?.linked);
  const googleCalendar = Boolean(google?.enabled && google.features.calendar);
  const canPlan = googleCalendar && !google?.needsReauth;
  const [suggesting, setSuggesting] = useState(false);
  const [chosenLayers, setChosenLayers] = useState<Partial<Layers>>(readLayers);
  const layers = useMemo<Layers>(
    () => ({ ...defaultLayers(edLinked), ...chosenLayers }),
    [edLinked, chosenLayers],
  );
  const [week, setWeek] = useState<WeekView | null>(null);
  const [weekError, setWeekError] = useState<string | null>(null);
  const [weekStart, setWeekStart] = useState<string | null>(null);
  /** Dernier jour affiché : la vue trois jours peut être à cheval sur deux semaines. */
  const [periodEnd, setPeriodEnd] = useState<string | null>(null);
  const [selected, setSelected] = useState<OverlayItem | null>(null);
  const action = useAction();
  const navigate = useNavigate();
  // École Directe rattaché mais pas prêt : sans ce test, le Timetable d'EDP attendrait la connexion sans fin et
  // masquerait aussi les autres couches. Session expirée : la feuille de reconnexion d'AppShell s'affiche.
  const coursesReady = edp.isLoggedIn;

  const loadWeek = useCallback(async (start: string) => {
    try {
      setWeek(await api.get<WeekView>(`/api/dashboard/week?start=${start}`));
      setWeekError(null);
    } catch (err) {
      setWeekError(err instanceof Error ? err.message : 'Agenda indisponible');
    }
  }, []);

  // Les cours ou Google Agenda suffisent au calcul des créneaux libres.
  const slotsShown = layers.slot && (edLinked || googleCalendar);
  const slots = useLoad(async () => {
    if (!slotsShown || !weekStart || !periodEnd) return [];
    const from = new Date(startOfLocalDay(weekStart, edp.timezone)).toISOString();
    const to = new Date(startOfLocalDay(addDays(periodEnd, 1), edp.timezone)).toISOString();
    const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    return (await api.get<FreeSlotsResponse>(`/api/calendar/free-slots?${query}`)).slots;
  }, [slotsShown, weekStart, periodEnd, edp.timezone]);

  const reload = async () => {
    if (weekStart) await Promise.all([loadWeek(weekStart), slots.reload()]);
  };
  useRefreshHandler(reload);

  const onPeriodChange = useCallback(
    (start: Date, end: Date) => {
      const iso = localIsoDate(start);
      setWeekStart(iso);
      setPeriodEnd(localIsoDate(end));
      void loadWeek(iso);
    },
    [loadWeek],
  );

  const toggle = (layer: Layer) => {
    const next = { ...chosenLayers, [layer]: !layers[layer] };
    setChosenLayers(next);
    writeLayers(next);
  };

  const freeSlots = slotsShown && !slots.error ? slots.data : undefined;
  const overlayItems = useMemo<OverlayItem[]>(() => {
    const items: OverlayItem[] = [];
    const eventTaskIds = new Set<string>();
    if (week?.events.ok) {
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
      for (const t of week?.scheduledTasks ?? []) {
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
    for (const s of freeSlots ?? []) {
      items.push({
        id: s.start,
        kind: 'slot',
        title: 'Créneau libre',
        start: new Date(s.start),
        end: new Date(s.end),
      });
    }
    return items;
  }, [week, freeSlots, layers]);

  const available: Layer[] = [
    ...(edLinked ? (['courses'] as const) : []),
    ...(googleCalendar ? (['event'] as const) : []),
    ...(edLinked || googleCalendar ? (['slot'] as const) : []),
    'task',
  ];

  const layerControls = (
    <>
      <div className="timetable-layer-toggles" role="group" aria-label="Couches affichées">
        {available.map((layer) => (
          <button
            type="button"
            key={layer}
            aria-pressed={layers[layer]}
            onClick={() => toggle(layer)}
            title={
              layers[layer]
                ? `Masquer : ${LAYER_LABELS[layer]}`
                : `Afficher : ${LAYER_LABELS[layer]}`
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
      {/* Planification automatique des tâches (anciennement dans la page Tâches). */}
      {canPlan && (
        <Button data-tour="suggest-slots" onClick={() => setSuggesting(true)}>
          Proposer des créneaux
        </Button>
      )}
    </>
  );

  const taskOf = (item: OverlayItem) =>
    item.task ?? week?.scheduledTasks.find((t) => t.id === item.event?.taskId) ?? null;
  const tz = week?.timezone ?? 'Europe/Paris';

  return (
    <>
      <Timetable
        isLoggedIn={edp.isLoggedIn}
        activeAccount={edp.activeAccount}
        accountId={edp.accountsListState[edp.activeAccount]?.id}
        fetchTimetable={edp.fetchTimetable}
        fetchCoursework={edp.fetchTimetableCoursework}
        edEnabled={edLinked && coursesReady && layers.courses}
        overlayItems={overlayItems}
        layerControls={layerControls}
        onPeriodChange={onPeriodChange}
        onOverlaySelect={setSelected}
        title="Agenda"
      />
      {!weekError && edLinked && layers.courses && !coursesReady && !ed?.needsReauth && (
        <div className="panel-floating-error" role="status">
          <p>Cours : choisissez l’élève dans les paramètres pour afficher l’emploi du temps.</p>
          <Button onClick={() => navigate('../settings/connexions')}>Paramètres</Button>
        </div>
      )}
      {weekError && (
        <div className="panel-floating-error" role="alert">
          <p>Agenda : {weekError}</p>
          <Button onClick={() => void reload()}>Réessayer</Button>
        </div>
      )}
      {!weekError && !suggesting && slotsShown && Boolean(slots.error) && (
        <div className="panel-floating-error" role="alert">
          <p>Créneaux libres : {errorMessage(slots.error)}</p>
          <Button onClick={() => void slots.reload()}>Réessayer</Button>
        </div>
      )}
      {suggesting && (
        <SuggestionsPopUp onClose={() => setSuggesting(false)} onScheduled={() => void reload()} />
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
            {canPlan &&
              selected.kind !== 'slot' &&
              (selected.event?.id ?? selected.task?.calendarEventId) && (
                <MoveEventForm
                  key={selected.id}
                  item={selected}
                  eventId={(selected.event?.id ?? selected.task?.calendarEventId) as string}
                  tz={tz}
                  onMoved={async () => {
                    setSelected(null);
                    await reload();
                    await edp.reloadPanelTasks();
                  }}
                />
              )}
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
                      await reload();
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
