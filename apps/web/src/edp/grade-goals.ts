/**
 * Objectif de moyenne d'une matière : note minimale à obtenir au prochain contrôle, ou aux suivants.
 *
 * Le calcul suit `calcAverage` d'EDP, avec le contrôle à venir ajouté comme le fait la simulation : simuler la
 * note annoncée fait atteindre l'objectif sur la page (coefficients, notes non significatives, « Abs », notes
 * simulées, arrondis).
 */
import { calcAverage } from '../vendor/edp/utils/gradesTools';
import { subjectCode } from './adapter';

/** Note telle que `calcAverage` d'EDP la lit (réelle ou simulée). */
export interface AverageGrade {
  value: number | string;
  coef: number | string;
  scale: number | string;
  isSignificant?: boolean;
}

export type GoalResult =
  /** Note minimale, dans le barème affiché. */
  | { status: 'needed'; value: number }
  | { status: 'reached' }
  | { status: 'impossible' }
  /** Moyenne incalculable (la page affiche N/A malgré des notes). */
  | { status: 'unknown' };

/** Moyenne sur 20 dans le barème affiché, arrondie comme le composant `Grade` d'EDP. */
export function toDisplayedScale(average: number, scale: number): number {
  return Math.round(((average * scale) / 20) * 100) / 100;
}

/**
 * @param target moyenne visée, sur 20
 * @param coef coefficient du prochain contrôle
 * @param scale barème affiché (20, ou celui choisi pour uniformiser les notes)
 */
export function goalResult(
  grades: AverageGrade[],
  { target, coef }: { target: number; coef: number },
  scale: number,
): GoalResult {
  const goal = toDisplayedScale(target, scale);
  const average = (extra: AverageGrade[] = []) =>
    toDisplayedScale(Number(calcAverage([...grades, ...extra])), scale);
  /** Moyenne après un contrôle noté `hundredths` centièmes de point. */
  const averageWith = (hundredths: number) => average([{ value: hundredths / 100, coef, scale }]);

  if (average() >= goal) return { status: 'reached' };
  const best = averageWith(scale * 100);
  if (Number.isNaN(best)) return { status: 'unknown' };
  if (best < goal) return { status: 'impossible' };
  // La moyenne croît avec la note : recherche par dichotomie, au centième.
  let low = 0;
  let high = scale * 100;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (averageWith(middle) >= goal) high = middle;
    else low = middle + 1;
  }
  // La moyenne affichée est arrondie : 15,99 suffirait à passer de 14 à 15. La note exacte (16) est annoncée.
  return {
    status: 'needed',
    value: Math.min(scale, Math.max(high / 100, exactGrade(grades, target, coef, scale))),
  };
}

/** Au-delà, un trimestre n'a plus assez de contrôles : Panel n'en propose pas davantage. */
const MAX_AUTO_TESTS = 10;

export type GoalPlan = GoalResult & {
  /** Nombre de contrôles à venir, tous avec le même coefficient et la même note. */
  tests: number;
};

/**
 * Répartit l'objectif sur plusieurs contrôles quand un seul ne suffit pas, ou demanderait une note trop difficile.
 * @param tests nombre de contrôles fixé à la main ; sinon, le plus petit qui convient
 * @param maxGrade note (sur 20) à ne pas dépasser. Un objectif aussi haut ne peut pas la respecter : il est alors
 * réparti seulement s'il est impossible.
 */
export function planGoal(
  grades: AverageGrade[],
  { target, coef, tests }: { target: number; coef: number; tests?: number },
  scale: number,
  maxGrade: number,
): GoalPlan {
  // Des contrôles de même note et de même coefficient pèsent autant qu'un seul de coefficient total.
  const plan = (count: number): GoalPlan => ({
    ...goalResult(grades, { target, coef: coef * count }, scale),
    tests: count,
  });
  if (tests) return plan(tests);
  const limit = target < maxGrade ? toDisplayedScale(maxGrade, scale) : scale;
  let result = plan(1);
  while (
    result.tests < MAX_AUTO_TESTS &&
    (result.status === 'impossible' || (result.status === 'needed' && result.value > limit))
  ) {
    result = plan(result.tests + 1);
  }
  return result;
}

/** Note qui donne exactement la moyenne visée, sans arrondi, au centième supérieur. */
function exactGrade(grades: AverageGrade[], target: number, coef: number, scale: number): number {
  let sum = 0;
  let coefs = 0;
  for (const g of grades) {
    if (!(g.isSignificant ?? true) || Number.isNaN(Number(g.value))) continue;
    sum += ((Number(g.value) * 20) / Number(g.scale)) * Number(g.coef);
    coefs += Number(g.coef);
  }
  const needed = (target * (coefs + coef) - sum) / coef;
  // Marge pour les erreurs de calcul flottant : 16,000000001 reste 16.
  return Math.ceil(needed * (scale / 20) * 100 - 1e-6) / 100;
}

interface GoalSubject {
  name: string;
  isCategory?: boolean;
}

/**
 * Matière d'un objectif. Son nom plutôt que son code : les notes synchronisées, affichées quand École Directe est
 * injoignable, n'ont pas le code. Le code départage deux matières de même nom.
 */
export function goalSubject(subjects: Record<string, GoalSubject>, subjectKey: string): string {
  const name = subjectCode(subjects[subjectKey]?.name ?? '') || subjectKey;
  const homonym = Object.entries(subjects).some(
    ([key, s]) => key !== subjectKey && !s.isCategory && subjectCode(s.name) === name,
  );
  return homonym ? `${name}:${subjectKey}` : name;
}

/** Période d'un objectif, avec son année scolaire (d'août à juillet) : `A001` revient chaque année. */
export function goalPeriod(startDate: Date, periodKey: string): string {
  const year = startDate.getFullYear() - (startDate.getMonth() < 7 ? 1 : 0);
  return `${year}:${periodKey}`;
}
