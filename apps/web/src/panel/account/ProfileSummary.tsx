/**
 * Résumé de l'année dans le cadre Profil de la page Compte : moyenne générale, streak, devoirs et prochain contrôle.
 * Mêmes classes que le cadre « Comportement » d'EDP ; chaque chiffre ouvre sa page.
 */
import { useEffect, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useEdp } from '../../edp/EdpProvider';
import type { EdpHomeworks } from '../../edp/tasks-adapter';
import { todayStr } from '../../format';
import VGrade from '../../vendor/edp/components/app/Grades/Grade';
import { homeworkProgress, nextExam } from './summary';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Grade = VGrade as ComponentType<any>;

interface Period {
  name: string;
  generalAverage?: number | string;
  streak: number;
  maxStreak: number;
}

interface FigureProps {
  label: string;
  to: string;
  /** Rang du chiffre : décale l'animation des points de chargement. */
  index: number;
  /** `undefined` pendant le chargement. */
  value: ReactNode;
  detail?: string;
}

function Figure({ label, to, index, value, detail }: FigureProps) {
  const loading = value === undefined;
  return (
    <Link className="behavior-type" to={to}>
      <span>{label}</span>
      <span className={`count${loading ? ' loading' : ''}`}>
        {loading
          ? [0, 1, 2].map((dot) => (
              <span key={dot} style={{ '--index': index * 3 + dot } as React.CSSProperties}>
                .
              </span>
            ))
          : value}
      </span>
      <span className="panel-summary-detail">{detail ?? '\u00a0'}</span>
    </Link>
  );
}

export function ProfileSummary() {
  const edp = useEdp();
  const { grades, activeAccount, isLoggedIn, fetchUserGrades, fetchHomeworks, sortGrades } = edp;
  const userData = edp.useUserData();
  const sortedGrades = userData.get('sortedGrades') as Record<string, Period> | undefined;
  const homeworks = userData.get('sortedHomeworks') as EdpHomeworks | undefined;
  const [gradesTried, setGradesTried] = useState(false);
  const [homeworksTried, setHomeworksTried] = useState(false);

  // Mêmes chargements que l'accueil d'EDP (Dashboard.jsx) : rien n'est redemandé si les données sont déjà là.
  const accountGrades = grades[activeAccount];
  const gradesSorted = sortedGrades !== undefined;
  useEffect(() => {
    if (!isLoggedIn || gradesSorted) return;
    if (accountGrades === undefined) {
      setGradesTried(false);
      void fetchUserGrades().then(() => setGradesTried(true));
    } else sortGrades(grades, activeAccount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grades, isLoggedIn, activeAccount]);
  const homeworksLoaded = homeworks !== undefined;
  useEffect(() => {
    if (!isLoggedIn || homeworksLoaded) return;
    setHomeworksTried(false);
    void fetchHomeworks().then(() => setHomeworksTried(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeworksLoaded, isLoggedIn, activeAccount]);

  // Chargement impossible (panne, session expirée) : « N/A », comme une moyenne inconnue dans EDP.
  const gradesPending =
    !isLoggedIn || (gradesTried && accountGrades === undefined) ? 'N/A' : undefined;
  const homeworksPending = !isLoggedIn || homeworksTried ? 'N/A' : undefined;

  const period = sortedGrades?.[userData.get('activePeriod') as string];
  const today = todayStr(edp.timezone);
  const progress = homeworks && homeworkProgress(homeworks, today);
  const exam = homeworks && nextExam(homeworks, today);

  return (
    <div className="behavior-types panel-profile-summary">
      <Figure
        label="Moyenne générale"
        to="../grades"
        index={0}
        value={
          sortedGrades ? (
            period ? (
              <Grade grade={{ value: period.generalAverage ?? 'N/A', scale: 20, coef: 1 }} />
            ) : (
              'N/A'
            )
          ) : (
            gradesPending
          )
        }
        detail={period?.name}
      />
      <Figure
        label="Streak"
        to="../grades"
        index={1}
        value={sortedGrades ? (period?.streak ?? 0) : gradesPending}
        detail={period && `Record : ${period.maxStreak}`}
      />
      <Figure
        label="Devoirs faits"
        to="../homeworks"
        index={2}
        value={
          progress
            ? progress.total
              ? `${progress.done}/${progress.total}`
              : '-'
            : homeworksPending
        }
        detail={progress && (progress.total ? '7 prochains jours' : 'Aucun à venir')}
      />
      <Figure
        label="Prochain contrôle"
        to={exam ? `../homeworks#${exam.date};${exam.id}` : '../homeworks'}
        index={3}
        value={
          homeworks ? (exam ? (exam.days ? `J-${exam.days}` : 'Jour J') : '-') : homeworksPending
        }
        detail={homeworks && (exam ? exam.subject : 'Aucun prévu')}
      />
    </div>
  );
}
