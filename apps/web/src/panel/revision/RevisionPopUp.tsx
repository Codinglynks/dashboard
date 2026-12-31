/**
 * Plan de révision avant un contrôle, sur le modèle de « Simuler une note » d'EDP : des séances proposées dans
 * les créneaux libres, ajustables (nombre, durée, jour, heure), et rien d'enregistré avant « Valider ».
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  addDays,
  daysBetween,
  REVISION_MINUTES,
  REVISION_OBJECTIVE_MAX,
  REVISION_SESSIONS_MAX,
  type RevisionAvailability,
  type RevisionPlan,
  type RevisionResult,
  type Task,
} from '@panel/shared';
import { Button, NumberInput } from '../../edp/components';
import { useEdp, type LinkedHomework } from '../../edp/EdpProvider';
import { taskData } from '../../edp/tasks';
import { fmtDayLong, fmtTime, todayStr } from '../../format';
import { CoursesNotice } from '../tasks/CoursesNotice';
import {
  isApiError,
  PanelDateInput,
  PanelEmpty,
  PanelError,
  PanelLoading,
  PanelModal,
  PanelTextArea,
  useAction,
  useLoad,
} from '../ui';
import { CalendarNotice } from './CalendarPopUp';
import { changeText, type ExamChange } from './exam-changes';
import { examStatement, proposeKeyless } from './objectives';
import {
  adapt,
  arrange,
  isDone,
  rowProblem,
  rowSlot,
  rowsOfPlan,
  type Arrangement,
  type SessionRow,
} from './sessions';

const GOOGLE_ERRORS = ['google_error', 'google_reauth_required', 'google_quota'];

const sessionsLabel = (count: number, minutes: number) =>
  `${count} séance${count > 1 ? 's' : ''} de ${minutes} minutes`;

function daysLabel(days: number): string {
  if (days < 0) return 'passé';
  if (days === 0) return 'aujourd’hui';
  return days === 1 ? 'demain' : `dans ${days} jours`;
}

interface Props {
  exam: LinkedHomework;
  /** Plan déjà enregistré pour ce contrôle, et ses séances. */
  plan: RevisionPlan | null;
  sessions: Task[];
  /** Le contrôle a été déplacé à la date d'`exam` : les séances à faire sont replacées. */
  change?: ExamChange;
  /** Le plan vient d'être créé ailleurs : c'est celui-là qui s'affiche. */
  alreadyPlanned?: boolean;
  tz: string;
  onClose: () => void;
  onSaved: (result: RevisionResult) => void;
  onDelete: (plan: RevisionPlan) => void;
}

export function RevisionPopUp(props: Props) {
  const { exam, plan, change, alreadyPlanned, tz, onClose, onDelete } = props;
  /** `false` : « Continuer sans Google Agenda ». */
  const [google, setGoogle] = useState(true);
  const availability = useLoad(
    () => taskData.revisionAvailability(exam.date, { planId: plan?.id, google }),
    [google],
  );
  const { data, error } = availability;
  const googleFailed = google && GOOGLE_ERRORS.some((code) => isApiError(error, code));

  return (
    <PanelModal className="panel-plan-pop-up panel-revision-pop-up" wide onClose={onClose}>
      <h2>Réviser</h2>
      <p className="panel-plan-task">
        {exam.subject} • {fmtDayLong(exam.date)} ({daysLabel(daysBetween(todayStr(tz), exam.date))})
      </p>
      {alreadyPlanned && <p>Ce contrôle a déjà un plan de révision : le voici.</p>}
      {plan && change ? (
        <ExamMovedNotice plan={plan} change={change} onKept={onClose} />
      ) : (
        <CalendarNotice exam={exam} tz={tz} />
      )}
      {data ? (
        <RevisionForm {...props} google={google} availability={data} reload={availability.reload} />
      ) : (
        <>
          {availability.loading ? (
            <PanelLoading />
          ) : (
            <PanelError error={error} onRetry={() => void availability.reload()} />
          )}
          {plan && <DeletePlanButton onClick={() => onDelete(plan)} />}
          <div className="panel-pop-up-buttons">
            {!availability.loading && googleFailed && (
              <Button onClick={() => setGoogle(false)}>Continuer sans Google Agenda</Button>
            )}
            <Button onClick={onClose}>Annuler</Button>
            <Button disabled>Valider</Button>
          </div>
        </>
      )}
    </PanelModal>
  );
}

/** Le changement du contrôle n'est plus signalé, et le plan reste tel quel. */
function useKeepPlan(plan: RevisionPlan, change: ExamChange, onKept: () => void) {
  const edp = useEdp();
  const action = useAction();
  const keep = () =>
    void action.run(async () => {
      await edp.keepRevision(plan.id, change);
      onKept();
    });
  return { ...action, keep };
}

function ExamMovedNotice({
  plan,
  change,
  onKept,
}: {
  plan: RevisionPlan;
  change: ExamChange;
  onKept: () => void;
}) {
  const { keep, busy, error } = useKeepPlan(plan, change, onKept);
  return (
    <div className="panel-revision-calendar">
      <p>
        {changeText(change, plan.examDate)} Vos séances à faire sont replacées avant cette date ;
        rien ne change avant validation.
      </p>
      {error && <p className="panel-form-error">{error}</p>}
      <Button state={busy ? 'submitting' : ''} disabled={busy} onClick={keep}>
        Garder le plan tel quel
      </Button>
    </div>
  );
}

/** Contrôle qui semble annulé : garder le plan ou le supprimer. */
export function ExamCancelledPopUp({
  plan,
  change,
  onClose,
  onDelete,
}: {
  plan: RevisionPlan;
  change: ExamChange;
  onClose: () => void;
  onDelete: (plan: RevisionPlan) => void;
}) {
  const { keep, busy, error } = useKeepPlan(plan, change, onClose);
  return (
    <PanelModal className="panel-exam-cancelled-pop-up" onClose={onClose}>
      <h2>Adapter le plan</h2>
      <p className="panel-plan-task">
        {plan.subject} • {fmtDayLong(plan.examDate)}
      </p>
      <p>
        {changeText(change)} Vous pouvez garder les séances de révision ou supprimer tout le plan.
      </p>
      {error && <p className="panel-form-error">{error}</p>}
      <div className="panel-pop-up-buttons">
        <Button state={busy ? 'submitting' : ''} disabled={busy} onClick={keep}>
          Garder
        </Button>
        <DeletePlanButton disabled={busy} onClick={() => onDelete(plan)} />
      </div>
    </PanelModal>
  );
}

function DeletePlanButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <Button className="panel-danger-button" disabled={disabled} onClick={onClick}>
      Supprimer le plan
    </Button>
  );
}

function RevisionForm({
  exam,
  plan,
  sessions,
  change: examChange,
  tz: userTz,
  onClose,
  onSaved,
  onDelete,
  google,
  availability,
  reload,
}: Props & { google: boolean; availability: RevisionAvailability; reload: () => Promise<void> }) {
  const tz = availability.timezone;
  const today = todayStr(userTz);
  const over = daysBetween(today, exam.date) < 1;
  const [planned, setPlanned] = useState<Arrangement>(() => {
    if (!plan) return arrange({ rows: [], exam, availability, now: Date.now() });
    const saved = rowsOfPlan(sessions, tz);
    if (examChange && !over) return adapt({ rows: saved, exam, availability, now: Date.now() });
    return { rows: saved, wanted: saved.length, shortage: null };
  });
  const { rows, shortage } = planned;
  const [count, setCount] = useState(planned.wanted);
  const [minutes, setMinutes] = useState(
    () => rows.find((r) => !isDone(r))?.minutes ?? REVISION_MINUTES.default,
  );
  const action = useAction();
  const objectives = useAction();
  const done = rows.filter(isDone).length;
  const problems = rows.map((row) =>
    rowProblem(row, { rows, exam, planDate: plan?.examDate, availability, now: Date.now() }),
  );

  /** Nouveau réglage : séances proposées à nouveau, sauf celles réglées à la main. */
  const settle = (next: { count: number; minutes: number }) => {
    // Le champ d'EDP renvoie sa valeur en perdant le focus : rien à recalculer, l'appui en cours serait perdu.
    if (next.count === count && next.minutes === minutes) return;
    setCount(next.count);
    setMinutes(next.minutes);
    const inRange =
      next.count >= Math.max(1, done) &&
      next.count <= REVISION_SESSIONS_MAX &&
      next.minutes >= REVISION_MINUTES.min &&
      next.minutes <= REVISION_MINUTES.max;
    // Saisie en cours (champ vide, « 6 » avant « 60 ») : les séances suivent quand la valeur est possible.
    if (inRange) setPlanned(arrange({ ...next, rows, exam, availability, now: Date.now() }));
  };
  const change = (row: SessionRow, patch: Partial<SessionRow>) => {
    action.setError(null);
    setPlanned({
      ...planned,
      rows: rows.map((r) => (r === row ? { ...r, ...patch, kept: true } : r)),
      shortage: null,
    });
  };
  const remove = (row: SessionRow) => {
    action.setError(null);
    const others = rows.filter((r) => r !== row).map((r) => ({ ...r, kept: true }));
    setPlanned({ rows: others, wanted: others.length, shortage: null });
    setCount(others.length);
  };

  const open = rows.filter((r) => !isDone(r) && r.date);
  const propose = () =>
    objectives.run(async () => {
      const ask = availability.aiKeyless ? proposeKeyless : taskData.proposeObjectives;
      const found = await ask({
        subject: exam.subject,
        statement: await examStatement(exam),
        sessions: open.map((r) => ({
          daysBefore: Math.max(0, daysBetween(r.date, exam.date)),
          minutes: r.minutes,
        })),
      });
      // Les séances ont pu changer pendant la réponse : chaque objectif va à la sienne.
      const byKey = new Map(open.map((r, i) => [r.key, found[i]]));
      setPlanned((now) => ({
        ...now,
        rows: now.rows.map((r) => ({ ...r, objective: byKey.get(r.key) ?? r.objective })),
      }));
    });

  const save = async () => {
    const res = await action.run(async () => {
      try {
        return await taskData.saveRevision(plan, {
          homeworkRef: exam.ref,
          subject: exam.subject,
          examDate: exam.date,
          google,
          sessions: rows
            .filter((r) => !isDone(r))
            .map((r) => ({
              id: r.task?.id,
              start: rowSlot(r, tz)!.start,
              minutes: r.minutes,
              // Laissé tel quel : la description de la tâche ne change pas.
              objective:
                r.task && r.objective === r.task.description
                  ? undefined
                  : r.objective?.trim() || null,
            })),
        });
      } catch (err) {
        // L'agenda a changé entre-temps : l'erreur s'affiche aussi sous la séance concernée.
        if (isApiError(err, 'slot_busy')) await reload();
        throw err;
      }
    });
    if (res) onSaved(res);
  };

  return (
    <form
      className="panel-revision-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {!over && (
        <div className="panel-revision-settings">
          <label className="panel-plan-duration">
            <span>Séances</span>
            <NumberInput
              min={Math.max(1, done)}
              max={REVISION_SESSIONS_MAX}
              value={count}
              onChange={(v: number) => settle({ count: v, minutes })}
              inputMode="numeric"
            />
          </label>
          <label className="panel-plan-duration">
            <span>Durée</span>
            <NumberInput
              min={REVISION_MINUTES.min}
              max={REVISION_MINUTES.max}
              step={5}
              value={minutes}
              onChange={(v: number) => settle({ count, minutes: v })}
              inputMode="numeric"
            />
            <span>minutes</span>
          </label>
        </div>
      )}
      <CoursesNotice issue={availability.coursesIssue} tz={tz} />
      {shortage && (shortage.placed > 0 || shortage.alternative) && (
        <div className="panel-revision-shortage">
          <p className="panel-form-error">
            {shortage.placed > 0
              ? `Il n’y a de la place que pour ${sessionsLabel(shortage.placed, shortage.minutes)}.`
              : `Aucun créneau libre de ${shortage.minutes} minutes avant le contrôle.`}
          </p>
          {shortage.alternative && (
            <Button onClick={() => settle(shortage.alternative!)}>
              Proposer {sessionsLabel(shortage.alternative.count, shortage.alternative.minutes)}
            </Button>
          )}
        </div>
      )}
      {shortage && shortage.placed === 0 && !shortage.alternative && (
        <PanelEmpty
          action={
            <Link className="button" to="settings/temps-libre" onClick={onClose}>
              Temps libre
            </Link>
          }
        >
          Aucun créneau libre avant le contrôle.
        </PanelEmpty>
      )}
      {rows.length === 0 && !shortage && !over && (
        <p className="panel-muted">Aucune séance dans ce plan.</p>
      )}
      <ul className="panel-revision-sessions">
        {rows.map((row, i) => (
          <SessionLine
            key={row.key}
            row={row}
            name={`Séance ${i + 1}`}
            exam={exam}
            today={today}
            tz={tz}
            readOnly={over}
            problem={over ? null : problems[i]!}
            onChange={(patch) => change(row, patch)}
            onObjective={(objective) =>
              setPlanned({
                ...planned,
                rows: rows.map((r) => (r === row ? { ...r, objective } : r)),
              })
            }
            onRemove={() => remove(row)}
          />
        ))}
      </ul>
      {(availability.aiLinked || availability.aiKeyless) && !over && open.length > 0 && (
        <div className="panel-revision-objectives">
          <Button
            state={objectives.busy ? 'submitting' : ''}
            disabled={objectives.busy || action.busy}
            onClick={() => void propose()}
          >
            Proposer des objectifs
          </Button>
          <span className="panel-muted">
            {availability.aiKeyless
              ? 'Le début de l’énoncé du contrôle est transmis à OVHcloud.'
              : 'L’énoncé du contrôle est transmis à votre IA.'}
          </span>
          {objectives.error && <p className="panel-form-error">{objectives.error}</p>}
        </div>
      )}
      {!plan && rows.length > 0 && (
        <p className="panel-muted">Rien n’est ajouté à votre agenda avant validation.</p>
      )}
      {action.error && <p className="panel-form-error">{action.error}</p>}
      {plan && <DeletePlanButton disabled={action.busy} onClick={() => onDelete(plan)} />}
      <div className="panel-pop-up-buttons">
        <Button onClick={onClose}>{over ? 'Fermer' : 'Annuler'}</Button>
        {!over && (
          <Button
            buttonType="submit"
            disabled={rows.length === 0 || problems.some(Boolean) || action.busy || objectives.busy}
            state={action.busy ? 'submitting' : ''}
          >
            Valider
          </Button>
        )}
      </div>
    </form>
  );
}

function SessionLine({
  row,
  name,
  exam,
  today,
  tz,
  readOnly,
  problem,
  onChange,
  onObjective,
  onRemove,
}: {
  row: SessionRow;
  name: string;
  exam: LinkedHomework;
  today: string;
  tz: string;
  readOnly: boolean;
  problem: string | null;
  onChange: (patch: Partial<SessionRow>) => void;
  onObjective: (objective: string) => void;
  onRemove: () => void;
}) {
  const slot = rowSlot(row, tz);
  const daysBefore = row.date ? daysBetween(row.date, exam.date) : 0;
  const editable = !readOnly && !isDone(row);
  return (
    <li>
      <div className="panel-revision-session-header">
        <span>
          {name}
          {daysBefore > 0 && <span className="panel-muted"> • J-{daysBefore}</span>}
        </span>
        {editable && (
          <Button aria-label={`Retirer : ${name}`} onClick={onRemove}>
            Retirer
          </Button>
        )}
      </div>
      {editable ? (
        <div className="panel-revision-session-time">
          <PanelDateInput
            aria-label={`${name}, jour`}
            min={today}
            max={addDays(exam.date, -1)}
            value={row.date}
            onChange={(e) => onChange({ date: e.target.value })}
            required
          />
          <span>
            <input
              className="panel-input panel-time-input"
              type="time"
              step={300}
              aria-label={`${name}, heure de début`}
              value={row.time}
              onChange={(e) => onChange({ time: e.target.value })}
              required
            />
            {slot && <span>à {fmtTime(slot.end, tz)}</span>}
          </span>
        </div>
      ) : (
        <p>
          {isDone(row) && 'Faite : '}
          {fmtDayLong(row.date)}
          {slot && `, ${fmtTime(slot.start, tz)} – ${fmtTime(slot.end, tz)}`}
        </p>
      )}
      {problem && <p className="panel-form-error">{problem}</p>}
      {row.objective !== null &&
        (editable ? (
          <label className="panel-field">
            <span>Objectif</span>
            <PanelTextArea
              rows={3}
              maxLength={REVISION_OBJECTIVE_MAX}
              value={row.objective}
              onChange={(e) => onObjective(e.target.value)}
            />
          </label>
        ) : (
          <p>{row.objective}</p>
        ))}
    </li>
  );
}
