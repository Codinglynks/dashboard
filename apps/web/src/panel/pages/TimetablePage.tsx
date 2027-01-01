/**
 * Agenda (`/agenda`, et `/timetable` qui y redirige) : seule vue de l'emploi du temps. Composant Timetable
 * d'EDP (couche « Cours » École Directe) avec, en surcouche, les événements Google Calendar, les créneaux
 * libres (`/api/dashboard/week/slots`) et les tâches planifiées (`/api/dashboard/week`). Chaque couche peut être affichée ou masquée
 * (préférence gardée localement). Les trajets (`/api/dashboard/week/travel`) suivent la couche « Agenda Google ».
 */
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ComponentType } from 'react';
import type { CalendarEvent, FreeSlots, Section, Task, Travel, WeekView } from '@panel/shared';
import { api, errorMessage } from '../../api';
import { useEdp } from '../../edp/EdpProvider';
import { localIsoDate } from '../../edp/data';
import { taskData } from '../../edp/tasks';
import { examOf } from '../../edp/taskFooter';
import { changeText } from '../revision/exam-changes';
import { BottomSheet, Button, WarningMessage } from '../../edp/components';
import VTimetable from '../../vendor/edp/components/app/Timetable/Timetable';
import { zonedToUtcMs } from '@panel/shared';
import {
  dayOf,
  durationMinutes,
  fmtDateTime,
  fmtDayLong,
  fmtTime,
  minutesInDay,
} from '../../format';
import { useIntegrations } from '../AppShell';
import { useAction, useLoad } from '../ui';
import { useRefreshHandler } from '../mobile/refresh';
import { toHHMM } from '../tasks/plan-time';
import { CancelledCoursesPopUp, type CancelledCourses } from '../tasks/CancelledCoursesPopUp';
import { CoursesNotice } from '../tasks/CoursesNotice';
import { courseDuplicates, type CourseHours } from '../tasks/course-duplicates';
import { SuggestionsPopUp } from '../tasks/SuggestionsPopUp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Timetable = VTimetable as ComponentType<any>;

type Layer = 'courses' | 'event' | 'slot' | 'task';
type Layers = Record<Layer, boolean>;

const LAYERS_KEY = 'panel:layers:agenda';
/** Préférence de l'ancienne page « Emploi du temps », fusionnée dans l'Agenda. */
const LEGACY_LAYERS_KEY = 'panel:layers:timetable';

/**
 * Couches par défaut : cours, agenda Google et tâches planifiées. Avec un compte scolaire, les créneaux libres
 * sont masqués par défaut : ils rempliraient tous les trous de l'emploi du temps.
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

/**
 * Cours lus, par élève et par semaine. Gardés hors de la page comme le cache du Timetable d'EDP, qui ne les redemande
 * pas quand on y revient.
 */
let knownCourses: Record<string, CourseHours[]> = {};

interface OverlayItem {
  id: string;
  kind: 'event' | 'slot' | 'task' | 'travel';
  title: string;
  start: Date;
  end: Date;
  event?: CalendarEvent;
  task?: Task;
  travel?: Travel;
}

const KIND_LABELS: Record<OverlayItem['kind'], string> = {
  event: 'Agenda Google',
  slot: 'Créneau libre',
  task: 'Tâche planifiée',
  travel: 'Temps de trajet',
};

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

/** Déplacement d'un événement Google Agenda ou d'une séance de révision : nouveau jour et nouvelles heures. */
function MoveEventForm({
  item,
  tz,
  onMove,
}: {
  item: OverlayItem;
  tz: string;
  onMove: (start: string, end: string) => Promise<void>;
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
        void move.run(() => onMove(new Date(start).toISOString(), new Date(end).toISOString()));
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

/** Vue 3 jours sur deux semaines : un événement à cheval sur les deux n'est gardé qu'une fois. */
function joinWeeks(a: WeekView, b: WeekView): WeekView {
  const join = <T extends { id: string }>(x: T[], y: T[]) => [
    ...x,
    ...y.filter((item) => !x.some((other) => other.id === item.id)),
  ];
  return {
    ...a,
    to: b.to,
    days: [...a.days, ...b.days],
    events:
      a.events.ok && b.events.ok
        ? { ok: true, data: join(a.events.data, b.events.data) }
        : a.events.ok
          ? b.events
          : a.events,
    scheduledTasks: join(a.scheduledTasks, b.scheduledTasks),
  };
}

export function TimetablePage() {
  const edp = useEdp();
  const { ed, google } = useIntegrations();
  const edLinked = Boolean(ed?.linked);
  const googleCalendar = Boolean(google?.enabled && google.features.calendar);
  // Sans Google Calendar, les créneaux libres sont calculés avec les cours.
  const canShowSlots = googleCalendar || edLinked;
  const canPlan = googleCalendar && !google?.needsReauth;
  const [suggesting, setSuggesting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [chosenLayers, setChosenLayers] = useState<Partial<Layers>>(readLayers);
  const layers = useMemo<Layers>(
    () => ({ ...defaultLayers(edLinked), ...chosenLayers }),
    [edLinked, chosenLayers],
  );
  const [weekStart, setWeekStart] = useState<string | null>(null);
  // Seconde semaine d'une vue 3 jours à cheval sur un week-end.
  const [nextWeekStart, setNextWeekStart] = useState<string | null>(null);
  const [selected, setSelected] = useState<OverlayItem | null>(null);
  const action = useAction();
  const navigate = useNavigate();
  // École Directe rattaché mais pas prêt : sans ce test, le Timetable d'EDP attendrait la connexion sans fin et
  // masquerait aussi les autres couches. Session expirée : la feuille de reconnexion d'AppShell s'affiche.
  const coursesReady = edp.isLoggedIn;

  const weekStarts = [weekStart, nextWeekStart].filter((start) => start !== null);
  const weekData = useLoad<WeekView | null>(
    async () =>
      weekStarts.length > 0
        ? (
            await Promise.all(
              weekStarts.map((start) => api.get<WeekView>(`/api/dashboard/week?start=${start}`)),
            )
          ).reduce(joinWeeks)
        : null,
    [weekStart, nextWeekStart],
  );
  const week = weekData.data ?? null;
  const weekError = weekData.error ? errorMessage(weekData.error) : null;

  // Demandés seulement quand la couche est affichée ; recalculés pour un autre élève ou après une reconnexion.
  const slotsStart = canShowSlots && layers.slot ? weekStart : null;
  const free = useLoad<Section<FreeSlots> | null>(async () => {
    if (!slotsStart) return null;
    const weeks = await Promise.all(
      weekStarts.map((start) =>
        api.get<Section<FreeSlots>>(`/api/dashboard/week/slots?start=${start}`),
      ),
    );
    return weeks.reduce((a, b) => {
      if (!a.ok || !b.ok) return a.ok ? b : a;
      return {
        ok: true,
        data: {
          slots: [...a.data.slots, ...b.data.slots],
          coursesIssue: a.data.coursesIssue ?? b.data.coursesIssue,
        },
      };
    });
  }, [slotsStart, nextWeekStart, ed?.selectedStudentId, ed?.needsReauth]);
  const freeSlots = slotsStart && free.data?.ok ? free.data.data : null;

  const travelStart = canPlan && layers.event ? weekStart : null;
  const travel = useLoad<Travel[] | null>(async () => {
    if (!travelStart) return null;
    const weeks = await Promise.all(
      weekStarts.map((start) =>
        api.get<Section<Travel[]>>(`/api/dashboard/week/travel?start=${start}`),
      ),
    );
    return weeks.flatMap((w) => (w.ok ? w.data : []));
  }, [travelStart, nextWeekStart, ed?.selectedStudentId, ed?.needsReauth]);
  const trips = travelStart ? travel.data : null;

  const [courses, setCourses] = useState(knownCourses);
  const student = edp.accountsListState[edp.activeAccount]?.id ?? edp.activeAccount;
  const { fetchTimetable: fetchCourses } = edp;
  const fetchTimetable = useCallback<typeof fetchCourses>(
    async (args) => {
      const read = await fetchCourses(args);
      knownCourses = { ...knownCourses, [`${student}:${localIsoDate(args.startDate)}`]: read };
      setCourses(knownCourses);
      return read;
    },
    [fetchCourses, student],
  );
  const coursesHere = useMemo(
    () =>
      [weekStart, nextWeekStart].flatMap((start) =>
        start ? (courses[`${student}:${start}`] ?? []) : [],
      ),
    [courses, student, weekStart, nextWeekStart],
  );
  // Cours annulés encore dans Google Agenda : cherchés seulement si la période affichée a un cours annulé.
  const cancelledHere =
    canPlan && edLinked ? coursesHere.filter((course) => course.isAnnule).length : 0;
  const periodFrom = weekStart ? new Date(`${weekStart}T00:00:00`).toISOString() : '';
  const cancelled = useLoad<CancelledCourses | null>(async () => {
    if (!cancelledHere) return null;
    const last = new Date(`${nextWeekStart ?? weekStart}T00:00:00`);
    last.setDate(last.getDate() + 7);
    const range = { from: periodFrom, to: last.toISOString() };
    const { events } = await api.get<{ events: CalendarEvent[] }>(
      `/api/calendar/cancelled-courses?${new URLSearchParams(range)}`,
    );
    return { ...range, events };
  }, [cancelledHere, weekStart, nextWeekStart, ed?.selectedStudentId]);
  const cancelledCourses =
    cancelledHere && cancelled.data?.from === periodFrom && cancelled.data.events.length > 0
      ? cancelled.data
      : null;

  const { syncRevisions } = edp;
  const reloadAgenda = async () => {
    await Promise.all([
      weekData.reload(),
      free.reload(),
      travel.reload(),
      cancelled.reload(),
      syncRevisions(true),
    ]);
  };
  useRefreshHandler(reloadAgenda);

  const onPeriodChange = useCallback(
    (start: Date, end: Date) => {
      const next = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
      setWeekStart(localIsoDate(start));
      setNextWeekStart(end >= next ? localIsoDate(next) : null);
      // Séances déplacées dans Google Agenda (l'API limite elle-même la fréquence de lecture).
      void syncRevisions();
    },
    [syncRevisions],
  );

  const toggle = (layer: Layer) => {
    const next = { ...chosenLayers, [layer]: !layers[layer] };
    setChosenLayers(next);
    writeLayers(next);
  };

  // Séances de révision : lues avec les tâches, déjà à jour quand on les coche, les déplace ou les supprime.
  const sessions = useMemo(() => edp.panelTasks?.filter((t) => t.planId) ?? [], [edp.panelTasks]);
  const coursesShown = edLinked && coursesReady && layers.courses;
  const cancelledEvents = cancelledCourses?.events;
  const overlayItems = useMemo<OverlayItem[]>(() => {
    const items: OverlayItem[] = [];
    const duplicates =
      coursesShown && week?.events.ok
        ? courseDuplicates(week.events.data, coursesHere, cancelledEvents ?? [], week.timezone)
        : null;
    const eventTaskIds = new Set<string>();
    const sessionEvents = new Map<string, CalendarEvent>();
    if (week?.events.ok) {
      for (const e of week.events.data) {
        // Une séance se dessine une fois, à l'heure de Panel ; supprimée de Panel, son événement est ordinaire.
        if (e.taskId && e.planId && sessions.some((t) => t.id === e.taskId)) {
          sessionEvents.set(e.taskId, e);
          continue;
        }
        if (e.allDay || duplicates?.has(e.id)) continue;
        if (e.taskId) eventTaskIds.add(e.taskId);
        const kind = e.taskId && !e.planId ? 'task' : 'event';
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
      for (const t of [...(week?.scheduledTasks.filter((t) => !t.planId) ?? []), ...sessions]) {
        if (!t.scheduledStart || !t.scheduledEnd || eventTaskIds.has(t.id)) continue;
        items.push({
          id: t.id,
          kind: 'task',
          title: t.title,
          start: new Date(t.scheduledStart),
          end: new Date(t.scheduledEnd),
          task: t,
          event: sessionEvents.get(t.id),
        });
      }
    }
    for (const t of trips ?? []) {
      items.push({
        id: `travel-${t.start}`,
        kind: 'travel',
        title: 'Trajet',
        start: new Date(t.start),
        end: new Date(t.end),
        travel: t,
      });
    }
    for (const s of freeSlots?.slots ?? []) {
      items.push({
        id: s.start,
        kind: 'slot',
        title: 'Créneau libre',
        start: new Date(s.start),
        end: new Date(s.end),
      });
    }
    return items;
  }, [week, sessions, layers, trips, freeSlots, coursesShown, coursesHere, cancelledEvents]);

  const available: Layer[] = [
    ...(edLinked ? (['courses'] as const) : []),
    ...(googleCalendar ? (['event'] as const) : []),
    ...(canShowSlots ? (['slot'] as const) : []),
    'task',
  ];

  const slotsError = slotsStart && free.error ? errorMessage(free.error) : null;
  const issue = freeSlots?.coursesIssue;
  const slotsNotice = (slotsError || issue) && (
    <div className="panel-slots-notice" role="status">
      {issue ? (
        <CoursesNotice issue={issue} tz={edp.timezone} />
      ) : (
        <WarningMessage condition>Créneaux libres : {slotsError}</WarningMessage>
      )}
      {issue?.reason === 'reauth' || issue?.reason === 'student' ? (
        <Button onClick={() => navigate('../settings/connexions')}>Paramètres</Button>
      ) : (
        <Button disabled={free.loading} onClick={() => void free.reload()}>
          Réessayer
        </Button>
      )}
    </div>
  );

  const cancelledNotice = cancelledCourses && (
    <div className="panel-slots-notice" role="status">
      <p className="panel-muted">
        {cancelledCourses.events.length > 1
          ? `${cancelledCourses.events.length} cours annulés sont encore dans Google Agenda.`
          : '1 cours annulé est encore dans Google Agenda.'}
      </p>
      <Button onClick={() => setRemoving(true)}>Voir</Button>
    </div>
  );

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
      {slotsNotice}
      {cancelledNotice}
    </>
  );

  const taskOf = (item: OverlayItem) =>
    item.task ?? week?.scheduledTasks.find((t) => t.id === item.event?.taskId) ?? null;
  const tz = week?.timezone ?? 'Europe/Paris';
  const studentMissing = edLinked && layers.courses && !coursesReady && !ed?.needsReauth;
  const session = selected?.task?.planId ? selected.task : null;
  const plan = session && edp.revisionPlans.find((p) => p.id === session.planId);
  const examChange = plan && edp.examChanges.get(plan.id);
  const moveSelected = async (item: OverlayItem, start: string, end: string) => {
    if (item.task?.planId) {
      const minutes = durationMinutes(start, end);
      const task = await taskData.moveSession(item.task.id, { start, minutes });
      edp.applyPanelTask(task);
      setSelected(null);
      if (plan && task.calendarState === 'pending')
        edp.openTaskAction({ kind: 'revision-calendar', exam: examOf(plan), error: null });
      return;
    }
    const eventId = item.event?.id ?? item.task?.calendarEventId;
    await api.patch(`/api/calendar/events/${encodeURIComponent(eventId!)}`, { start, end });
    setSelected(null);
    await reloadAgenda();
    await edp.reloadPanelTasks();
  };

  return (
    <>
      <Timetable
        isLoggedIn={edp.isLoggedIn}
        activeAccount={edp.activeAccount}
        accountId={edp.accountsListState[edp.activeAccount]?.id}
        fetchTimetable={fetchTimetable}
        fetchCoursework={edp.fetchTimetableCoursework}
        edEnabled={coursesShown}
        overlayItems={overlayItems}
        layerControls={layerControls}
        onPeriodChange={onPeriodChange}
        onOverlaySelect={setSelected}
        title="Agenda"
      />
      {!weekError && studentMissing && (
        <div className="panel-floating-error" role="status">
          <p>Cours : choisissez l’élève dans les paramètres pour afficher l’emploi du temps.</p>
          <Button onClick={() => navigate('../settings/connexions')}>Paramètres</Button>
        </div>
      )}
      {weekError && (
        <div className="panel-floating-error" role="alert">
          <p>Agenda : {weekError}</p>
          <Button onClick={() => void weekData.reload()}>Réessayer</Button>
        </div>
      )}
      {suggesting && (
        <SuggestionsPopUp
          onClose={() => setSuggesting(false)}
          onScheduled={() => void reloadAgenda()}
        />
      )}
      {removing && cancelledCourses && (
        <CancelledCoursesPopUp
          courses={cancelledCourses}
          onClose={() => setRemoving(false)}
          onRemoved={(ids) => {
            const events = cancelledCourses.events.filter((e) => !ids.includes(e.id));
            cancelled.setData({ ...cancelledCourses, events });
            if (events.length === 0) setRemoving(false);
            void weekData.reload();
            void free.reload();
            void travel.reload();
          }}
        />
      )}
      {selected && (
        <BottomSheet
          heading={selected.title}
          onClose={() => setSelected(null)}
          firstResizingBreakpoint={1}
        >
          <article className="course-details panel-overlay-details">
            <div className={`course-status-card panel-overlay-card panel-overlay-${selected.kind}`}>
              <span>{session ? 'Révision' : KIND_LABELS[selected.kind]}</span>
              <strong>{fmtDateTime(selected.start.toISOString(), tz)}</strong>
              <p>
                {fmtTime(selected.start.toISOString(), tz)} –{' '}
                {fmtTime(selected.end.toISOString(), tz)}
              </p>
            </div>
            <dl>
              {plan && (
                <div>
                  <dt>Contrôle</dt>
                  <dd>
                    {plan.subject}, {fmtDayLong(plan.examDate)}
                    {examChange && `. ${changeText(examChange)}`}
                  </dd>
                </div>
              )}
              {session?.calendarState === 'pending' && (
                <div>
                  <dt>Google Agenda</dt>
                  <dd>Pas encore {session.calendarEventId ? 'à jour' : 'ajoutée'}</dd>
                </div>
              )}
              {selected.event?.location && (
                <div>
                  <dt>Lieu</dt>
                  <dd>{selected.event.location}</dd>
                </div>
              )}
              {selected.travel?.from && (
                <div>
                  <dt>Départ</dt>
                  <dd>{selected.travel.from}</dd>
                </div>
              )}
              {selected.travel?.to && (
                <div>
                  <dt>Arrivée</dt>
                  <dd>{selected.travel.to}</dd>
                </div>
              )}
              {taskOf(selected)?.description && (
                <div>
                  <dt>{session ? 'Objectif' : 'Description'}</dt>
                  <dd>{taskOf(selected)?.description}</dd>
                </div>
              )}
            </dl>
            {(session ||
              (canPlan &&
                selected.kind !== 'slot' &&
                (selected.event?.id ?? selected.task?.calendarEventId))) && (
              <MoveEventForm
                key={selected.id}
                item={selected}
                tz={tz}
                onMove={(start, end) => moveSelected(selected, start, end)}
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
              {session && plan && (
                <Button
                  onClick={() => {
                    setSelected(null);
                    edp.openTaskAction({ kind: 'revision', exam: examOf(plan) });
                  }}
                >
                  {examChange ? 'Adapter le plan' : 'Modifier le plan'}
                </Button>
              )}
              {session && (
                <Button
                  className="panel-danger-button"
                  onClick={() => {
                    setSelected(null);
                    edp.openTaskAction({ kind: 'delete', task: session });
                  }}
                >
                  Supprimer
                </Button>
              )}
              {!session &&
                selected.kind === 'task' &&
                (selected.task?.id ?? selected.event?.taskId) && (
                  <Button
                    state={action.busy ? 'submitting' : ''}
                    disabled={action.busy}
                    onClick={() =>
                      void action.run(async () => {
                        await api.del(
                          `/api/calendar/schedule/${selected.task?.id ?? selected.event?.taskId}`,
                        );
                        setSelected(null);
                        await reloadAgenda();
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
