import type { EdGradeInfo } from '@panel/shared';

export type GradeTone = 'very-good' | 'good' | 'average' | 'bad' | 'very-bad';

/** Note ramenée sur 20 (null si la note n'est pas numérique : « Abs », « Disp »…). */
export function toScore(value: string | null, outOf: string | null): number | null {
  const v = Number((value ?? '').replace(',', '.'));
  const o = Number((outOf ?? '').replace(',', '.'));
  if (!Number.isFinite(v) || !Number.isFinite(o) || o <= 0 || v < 0) return null;
  return (v / o) * 20;
}

/** Couleur d'une moyenne sur 20 (seuils de l'échelle d'Ecole Directe Plus). */
export function toneOf(average20: number): GradeTone {
  if (average20 >= 15) return 'very-good';
  if (average20 >= 13) return 'good';
  if (average20 >= 10) return 'average';
  if (average20 >= 8) return 'bad';
  return 'very-bad';
}

export interface ScoredGrade {
  grade: EdGradeInfo;
  score: number | null;
  coef: number;
}

export interface SubjectAverage {
  subject: string;
  average: number | null;
  grades: ScoredGrade[];
}

/**
 * Moyennes pondérées par matière (coefficients), puis moyenne générale = moyenne des moyennes
 * de matière. Les notes non numériques sont listées mais ignorées dans les calculs.
 */
export function computeAverages(grades: EdGradeInfo[]): {
  subjects: SubjectAverage[];
  general: number | null;
} {
  const bySubject = new Map<string, ScoredGrade[]>();
  for (const grade of grades) {
    const coefRaw = Number((grade.coef ?? '').replace(',', '.'));
    const scored: ScoredGrade = {
      grade,
      score: toScore(grade.value, grade.outOf),
      coef: Number.isFinite(coefRaw) && coefRaw > 0 ? coefRaw : 1,
    };
    const list = bySubject.get(grade.subject) ?? [];
    list.push(scored);
    bySubject.set(grade.subject, list);
  }
  const subjects: SubjectAverage[] = [...bySubject.entries()]
    .map(([subject, list]) => {
      let sum = 0;
      let weight = 0;
      for (const s of list) {
        if (s.score === null) continue;
        sum += s.score * s.coef;
        weight += s.coef;
      }
      return {
        subject,
        average: weight > 0 ? sum / weight : null,
        grades: list.sort((a, b) => (b.grade.date ?? '').localeCompare(a.grade.date ?? '')),
      };
    })
    .sort((a, b) => a.subject.localeCompare(b.subject, 'fr'));
  const averages = subjects.map((s) => s.average).filter((a): a is number => a !== null);
  const general = averages.length
    ? averages.reduce((acc, a) => acc + a, 0) / averages.length
    : null;
  return { subjects, general };
}
