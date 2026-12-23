/**
 * Contrôle déplacé ou annulé depuis l'enregistrement de son plan de révision : comparaison avec les devoirs à venir
 * déjà chargés, sans requête de plus. Fonctions pures.
 */
import { homeworkRef, type RevisionPlan } from '@panel/shared';
import type { Raw } from '../../edp/data';
import type { LinkedHomework } from '../../edp/EdpProvider';
import { fmtDayLong } from '../../format';

/** Devoirs à venir d'un élève, tels que l'école vient de les renvoyer. */
export interface UpcomingHomework {
  studentId: number;
  school: 'ecoledirecte' | 'pronote';
  /** Dernier jour couvert (AAAA-MM-JJ) ; au-delà, un contrôle absent ne veut rien dire. `null` : sans limite. */
  until: string | null;
  days: Record<string, Raw[]>;
}

export type ExamChange =
  | {
      kind: 'moved';
      /** `false` : le contrôle a disparu, un autre de la même matière est prévu. */
      sure: boolean;
      exam: LinkedHomework;
      key: string;
    }
  | { kind: 'cancelled'; key: string };

const sameSubject = (a: string, b: string) =>
  a.trim().localeCompare(b.trim(), 'fr', { sensitivity: 'base' }) === 0;

const distance = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b));

/**
 * Plans rattachés à leur contrôle d'aujourd'hui, et changements à signaler par plan. Un contrôle ressaisi pour le même
 * jour (Pronote change l'identifiant avec l'énoncé) garde son plan, sans rien demander.
 */
export function followExams(
  plans: RevisionPlan[],
  upcoming: UpcomingHomework | null,
  today: string,
): { plans: RevisionPlan[]; changes: Map<string, ExamChange> } {
  const changes = new Map<string, ExamChange>();
  const homework = Object.entries(upcoming?.days ?? {}).flatMap(([date, items]) =>
    items.map((h) => ({
      ref: homeworkRef(upcoming!.studentId, Number(h.idDevoir), upcoming!.school),
      date,
      subject: String(h.matiere ?? ''),
      isExam: Boolean(h.interrogation),
    })),
  );
  // Aucun devoir du tout : l'école n'a sans doute rien renvoyé, on n'en conclut rien.
  if (!upcoming || homework.length === 0) return { plans, changes };

  const student = homeworkRef(upcoming.studentId, '', upcoming.school);
  const planned = new Set(plans.map((p) => p.homeworkRef));
  const missing = plans.filter(
    (p) =>
      p.homeworkRef.startsWith(student) &&
      p.examDate > today &&
      (upcoming.until === null || p.examDate <= upcoming.until) &&
      !homework.some((h) => h.ref === p.homeworkRef),
  );
  const takeExam = (plan: RevisionPlan, isSuitable: (date: string) => boolean) => {
    const [exam] = homework
      .filter(
        (h) =>
          h.isExam &&
          !planned.has(h.ref) &&
          sameSubject(h.subject, plan.subject) &&
          isSuitable(h.date),
      )
      .sort((a, b) => distance(a.date, plan.examDate) - distance(b.date, plan.examDate));
    if (exam) planned.add(exam.ref);
    return exam && { ref: exam.ref, date: exam.date, subject: exam.subject };
  };

  const retyped = new Map<string, string>();
  for (const plan of missing) {
    const exam = takeExam(plan, (date) => date === plan.examDate);
    if (exam) retyped.set(plan.id, exam.ref);
  }
  const signal = (plan: RevisionPlan, change: ExamChange) => {
    if (change.key !== plan.dismissedChange) changes.set(plan.id, change);
  };
  for (const plan of plans) {
    const same = homework.find((h) => h.ref === plan.homeworkRef);
    if (same && same.date !== plan.examDate) {
      const exam = { ref: same.ref, date: same.date, subject: same.subject };
      signal(plan, { kind: 'moved', sure: true, exam, key: `${exam.ref}@${exam.date}` });
    } else if (missing.includes(plan) && !retyped.has(plan.id)) {
      const exam = takeExam(plan, (date) => date > today);
      signal(
        plan,
        exam
          ? { kind: 'moved', sure: false, exam, key: `${exam.ref}@${exam.date}` }
          : { kind: 'cancelled', key: 'cancelled' },
      );
    }
  }
  return {
    plans: retyped.size
      ? plans.map((p) => ({ ...p, homeworkRef: retyped.get(p.id) ?? p.homeworkRef }))
      : plans,
    changes,
  };
}

/** « contrôle déplacé », « contrôle annulé » : badge d'une séance. */
export const changeBadge = (change: ExamChange) =>
  change.kind === 'moved' ? 'contrôle déplacé' : 'contrôle annulé';

/** `examDate` : jour du contrôle, quand le texte autour ne le dit pas. */
export function changeText(change: ExamChange, examDate?: string): string {
  const exam = examDate ? `Le contrôle du ${fmtDayLong(examDate)}` : 'Ce contrôle';
  if (change.kind === 'cancelled')
    return `${exam} n’est plus dans votre cahier de texte : il semble annulé.`;
  const after = fmtDayLong(change.exam.date);
  return change.sure
    ? `${exam} est déplacé au ${after}.`
    : `${exam} n’est plus dans votre cahier de texte : il semble déplacé au ${after}.`;
}
