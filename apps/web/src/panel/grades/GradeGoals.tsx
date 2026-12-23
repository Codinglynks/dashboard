/**
 * Objectifs de moyenne de la page Notes : un par matière et par période, avec la note à obtenir au prochain
 * contrôle. Même organisation que la simulation d'EDP (GradeSimulation.jsx), dont la fenêtre reprend le
 * formulaire : un fournisseur autour de la page, un déclencheur dans la ligne de chaque matière.
 */
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import type { GradeGoal, GradeGoalKey } from '@panel/shared';
import { errorMessage } from '../../api';
import { Button, NumberInput, PopUp } from '../../edp/components';
import { edData } from '../../edp/data';
import { useEdp } from '../../edp/EdpProvider';
import { goalPeriod, goalResult, goalSubject, toDisplayedScale } from '../../edp/grade-goals';
import type { AverageGrade, GoalResult } from '../../edp/grade-goals';
import { TargetIcon } from '../icons';
import { useNotify } from '../mail/useNotify';
import { useAction } from '../ui';

interface Subject {
  name: string;
  average: number | string;
  isCategory?: boolean;
  grades: AverageGrade[];
}

interface OpenGoal {
  subjectKey: string;
  periodKey: string;
}

interface GoalsContextValue {
  /** `undefined` tant que les objectifs ne sont pas chargés. */
  goals: GradeGoal[] | undefined;
  open: (goal: OpenGoal) => void;
}

const GoalsContext = createContext<GoalsContextValue | null>(null);

const MIN_TARGET = 0.1;
const MIN_COEF = 0.1;
const MAX_COEF = 100;

const sameGoal = (a: GradeGoalKey, b: GradeGoalKey) =>
  a.period === b.period && a.subject === b.subject;

/** Nombre affiché comme les notes d'EDP. */
const display = (value: number | string) => String(value).replace('.', ',');

/** Matière, clé de son objectif et barème affiché (20, ou celui choisi pour uniformiser les notes). */
function useGoalSubject({ subjectKey, periodKey }: OpenGoal) {
  const edp = useEdp();
  const periods = edp.useUserData('sortedGrades').get() as
    Record<string, { startDate: Date; subjects: Record<string, Subject> }> | undefined;
  const settings = edp.useUserSettings();
  const period = periods?.[periodKey];
  const subject = period?.subjects[subjectKey];
  if (!period || !subject) return null;
  return {
    subject,
    key: {
      period: goalPeriod(period.startDate, periodKey),
      subject: goalSubject(period.subjects, subjectKey),
    },
    scale: settings.get('isGradeScaleEnabled') ? Number(settings.get('gradeScale')) : 20,
  };
}

function goalLabel(target: string, result: GoalResult, coef: number) {
  switch (result.status) {
    case 'needed':
      return (
        <>
          Objectif {target} : {display(result.value)}
          {coef !== 1 && <sup>({display(coef)})</sup>} minimum
        </>
      );
    case 'reached':
      return <>Objectif {target} atteint</>;
    case 'impossible':
      return <>Objectif {target} : impossible en un seul contrôle</>;
    default:
      return <>Objectif {target}</>;
  }
}

/** Couleurs des moyennes d'EDP (Grades.css). */
const RESULT_CLASSES = { needed: '', reached: 'good', impossible: 'bad', unknown: '' };

/** Déclencheur à côté du « + » et de l'œil ; avec un objectif, la note à obtenir, sous les notes. */
export function SubjectGoal(props: OpenGoal) {
  const context = useContext(GoalsContext);
  const row = useGoalSubject(props);
  if (!context?.goals || !row) return null;
  const goal = context.goals.find((g) => sameGoal(g, row.key));
  const open = () => context.open(props);
  const button = {
    role: 'button',
    tabIndex: 0,
    onClick: open,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      open();
    },
  };
  if (!goal) {
    return (
      <span
        className="grade-simulation-trigger subject-goal-trigger"
        aria-label="Fixer un objectif de moyenne"
        {...button}
      >
        <TargetIcon />
      </span>
    );
  }
  const result = goalResult(row.subject.grades, goal, row.scale);
  return (
    <span className="subject-goal">
      <span
        className={`grade-simulation-trigger subject-goal-trigger defined ${RESULT_CLASSES[result.status]}`}
        title="Modifier l’objectif"
        {...button}
      >
        <TargetIcon />
        <span>
          {goalLabel(display(toDisplayedScale(goal.target, row.scale)), result, goal.coef)}
        </span>
      </span>
    </span>
  );
}

function resultText(result: GoalResult, average: string, scale: number): string {
  switch (result.status) {
    case 'needed':
      return `Note à obtenir au prochain contrôle : ${display(result.value)}/${scale} minimum`;
    case 'reached':
      return `Objectif atteint : votre moyenne est de ${average}/${scale}`;
    case 'impossible':
      return `Impossible à atteindre en un seul contrôle, même avec ${scale}/${scale}`;
    default:
      return '';
  }
}

/** Même correction que `NumberInput` d'EDP quand on quitte le champ (validation avec la touche Entrée). */
const clamp = (value: number, min: number, max: number) =>
  Number.isNaN(value) ? min : Math.min(max, Math.max(min, value));

function GoalPopUp({
  open,
  goals,
  onSave,
  onDelete,
  onClose,
}: {
  open: OpenGoal;
  goals: GradeGoal[];
  onSave: (goal: GradeGoal) => Promise<void>;
  onDelete: (key: GradeGoalKey) => Promise<void>;
  onClose: () => void;
}) {
  const row = useGoalSubject(open);
  const current = row && goals.find((g) => sameGoal(g, row.key));
  const scale = row?.scale ?? 20;
  const average =
    row && !Number.isNaN(Number(row.subject.average))
      ? toDisplayedScale(Number(row.subject.average), scale)
      : null;
  const [target, setTarget] = useState(() => {
    if (current) return toDisplayedScale(current.target, scale);
    // Proposition : le point entier au-dessus de la moyenne.
    return average === null ? scale / 2 : Math.min(scale, Math.floor(average) + 1);
  });
  const [coef, setCoef] = useState(current?.coef ?? 1);
  const [closing, setClosing] = useState(false);
  const action = useAction();
  if (!row) return null;

  const close = () => setClosing(true);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (action.busy || closing) return;
    void action.run(async () => {
      await onSave({
        ...row.key,
        target: (clamp(target, MIN_TARGET, scale) * 20) / scale,
        coef: clamp(coef, MIN_COEF, MAX_COEF),
      });
      close();
    });
  };
  const isFilled = target > 0 && coef > 0;
  const result = isFilled
    ? goalResult(row.subject.grades, { target: (target * 20) / scale, coef }, scale)
    : null;

  return (
    <PopUp className="grade-simulation-pop-up" onClose={onClose} externalClosing={closing}>
      <form id="SUN-form" className="grade-goal-form" onSubmit={submit} noValidate>
        <div className="grade-simulation-wrapper">
          <h2>{current ? 'Modifier l’objectif' : 'Fixer un objectif'}</h2>
          <p>
            {row.subject.name}
            {average !== null && ` (moyenne : ${display(average)})`}
          </p>
          <div className="grade-simulation-field">
            Objectif :{' '}
            <NumberInput
              instantFocus={true}
              className="simulation-input"
              aria-label="Objectif de moyenne"
              inputMode="decimal"
              enterKeyHint="done"
              min={MIN_TARGET}
              max={scale}
              value={target}
              onChange={setTarget}
              displayArrowsControllers={false}
            />
            /{scale}
          </div>
          <div className="grade-simulation-field">
            Coefficient du prochain contrôle :{' '}
            <NumberInput
              className="simulation-input"
              aria-label="Coefficient du prochain contrôle"
              inputMode="decimal"
              enterKeyHint="done"
              min={MIN_COEF}
              max={MAX_COEF}
              step={0.1}
              value={coef}
              onChange={setCoef}
              displayArrowsControllers={false}
            />
          </div>
          <p className="grade-goal-result" aria-live="polite">
            {result && resultText(result, display(average ?? ''), scale)}
          </p>
          {action.error && <p className="panel-form-error">{action.error}</p>}
        </div>
        <div className="grade-simulation-buttons">
          {current && (
            <Button
              className="close simulation-form-button"
              value="Supprimer"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  await onDelete(row.key);
                  close();
                })
              }
            />
          )}
          <Button className="close simulation-form-button" value="Annuler" onClick={close} />
          <Button
            className="submit simulation-form-button"
            value="Valider"
            type="submit"
            disabled={action.busy}
          />
        </div>
      </form>
    </PopUp>
  );
}

/** Objectifs de l'élève affiché, et leur fenêtre : à placer autour de la page Notes d'EDP. */
export function GradeGoalsProvider({ children }: { children: ReactNode }) {
  const edp = useEdp();
  const studentId = edp.accountsListState[edp.activeAccount]?.id ?? 0;
  const [goals, setGoals] = useState<GradeGoal[] | undefined>(undefined);
  const [opened, setOpened] = useState<OpenGoal | null>(null);
  const notify = useRef<(content: ReactNode) => void>(() => undefined);
  notify.current = useNotify();

  useEffect(() => {
    let cancelled = false;
    setGoals(undefined);
    setOpened(null);
    edData
      .gradeGoals(studentId)
      .then((list) => {
        if (!cancelled) setGoals(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) notify.current(`Objectifs indisponibles : ${errorMessage(err)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const without = (list: GradeGoal[] = [], key: GradeGoalKey) =>
    list.filter((g) => !sameGoal(g, key));

  return (
    <GoalsContext.Provider value={{ goals, open: setOpened }}>
      {children}
      {opened && goals && (
        <GoalPopUp
          open={opened}
          goals={goals}
          onSave={async (goal) => {
            await edData.saveGradeGoal(studentId, goal);
            setGoals((list) => [...without(list, goal), goal]);
          }}
          onDelete={async (key) => {
            await edData.deleteGradeGoal(studentId, key);
            setGoals((list) => without(list, key));
          }}
          onClose={() => setOpened(null)}
        />
      )}
    </GoalsContext.Provider>
  );
}

/** Point d'extension de Results.jsx et MobileResults.jsx (vendor/edp). */
export const renderSubjectGoal = (subjectKey: string, periodKey: string) => (
  <SubjectGoal subjectKey={subjectKey} periodKey={periodKey} />
);
