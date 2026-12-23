/**
 * Rendus des phrases d'encouragement aux points d'extension d'EDP : détail d'une note (`Information`), score
 * de streak (`StreakScore`) et jour du Cahier de textes dont tout est fait (`Notebook`).
 */
import { localIsoDate } from './data';
import {
  DAY_PHRASES,
  dayMood,
  GRADE_PHRASES,
  gradeMood,
  pickPhrase,
  STREAK_PHRASES,
  streakMood,
} from './encouragement-phrases';
import { useEdp } from './EdpProvider';
import type { EncouragementRenderers } from './EdpProvider';

interface SortedPeriod {
  endDate: Date;
  subjects: Record<string, { grades: { value: number | string; isReal: boolean }[] }>;
}

function StreakEncouragement({ streak, record }: { streak: number; record: number }) {
  const userData = useEdp().useUserData();
  const code = userData.get('activePeriod') as string | undefined;
  const periods = userData.get('sortedGrades') as Record<string, SortedPeriod> | undefined;
  const period = code ? periods?.[code] : undefined;
  if (!period) return null; // notes en cours de chargement
  const mood = streakMood(streak, record, {
    hasGrades: Object.values(period.subjects).some((s) =>
      s.grades.some((g) => g.isReal && typeof g.value === 'number'),
    ),
    isOver: Date.now() > period.endDate.getTime(),
  });
  return (
    <p className="streak-encouragement">
      {pickPhrase(STREAK_PHRASES[mood], `${code}:${streak}`, localIsoDate(new Date()))}
    </p>
  );
}

export const encouragementRenderers: EncouragementRenderers = {
  grade: (grade) => {
    const mood = gradeMood(grade);
    if (!mood) return null;
    return (
      <p className="grade-encouragement">
        {pickPhrase(GRADE_PHRASES[mood], grade.id, localIsoDate(new Date()))}
      </p>
    );
  },
  streak: (streak, record) => <StreakEncouragement streak={streak} record={record} />,
  day: (tasks, day) => {
    const today = localIsoDate(new Date());
    const mood = dayMood(tasks, day, today);
    if (!mood) return null;
    return <p className="day-encouragement">{pickPhrase(DAY_PHRASES[mood], day, today)}</p>;
  },
};
