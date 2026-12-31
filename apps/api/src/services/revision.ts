/**
 * Plans de révision : temps disponible avant un contrôle, vérification des heures validées, création et suivi.
 * La répartition elle-même est une fonction pure partagée avec la fenêtre « Réviser » (@panel/shared,
 * revision-planner.ts).
 */
import {
  AI_KEYLESS_PROVIDER,
  REVISION_WINDOW_DAYS,
  revisionSessionProblem,
  type BusyTime,
  type CoursesIssue,
  type RevisionAvailability,
  type RevisionPlan,
} from '@panel/shared';
import {
  createPlan,
  getPlan,
  getPlanFor,
  listSessions,
  listSessionsBetween,
  moveSessionStatement,
  toPlan,
  updatePlan,
  type Exam,
  type NewSession,
  type PlanRow,
  type SessionTime,
} from '../db/revision';
import { getAiSettings } from '../db/ai';
import { getSettings } from '../db/settings';
import { getTask, type TaskRow } from '../db/tasks';
import type { Bindings } from '../env';
import { listAllEvents } from '../integrations/google/calendar';
import { HttpError, notFound } from '../lib/http';
import { addDays, startOfLocalDay } from '../lib/time';
import { coursesAround, readCalendar, sessionInterval, toSlot } from './agenda';
import { cancelledCourseOf } from './course-match';
import type { Background, BusyCourses } from './courses';
import { sendSessions, sessionEventId, usesCalendar } from './revision-calendar';
import { computeFreeSlots, type Interval } from './slots';
import { computeTravel } from './travel';

/** Tolérance sur l'heure de début : le temps de lire la proposition et de valider. */
const LATE_MS = 5 * 60_000;

interface Request {
  env: Bindings;
  userId: string;
  /** `false` : Google Agenda n'est pas lu. */
  google: boolean;
  background: Background;
}

export interface PlanWithSessions {
  plan: RevisionPlan;
  sessions: TaskRow[];
  /** Google Agenda n'a pas tout reçu. */
  calendarError: string | null;
}

const planNotFound = () => notFound('Plan introuvable');

type BusyInterval = Interval & Pick<BusyTime, 'kind' | 'label'>;

/**
 * Cours lus, ou une erreur : contrairement à un créneau proposé avec un avertissement, une séance ne doit jamais
 * tomber pendant un cours. Une copie ancienne mais complète suffit, avec sa date.
 */
function requireCourses({ issue }: BusyCourses): void {
  switch (issue?.reason) {
    case undefined:
    case 'outdated':
      return;
    case 'student':
      throw new HttpError(409, 'student_required', 'Choisissez un élève');
    case 'reauth':
      throw new HttpError(
        409,
        'reauth_required',
        `Session ${issue!.school === 'pronote' ? 'Pronote' : 'École Directe'} expirée : reconnectez-vous`,
      );
    default:
      throw new HttpError(502, 'timetable_unavailable', 'L’emploi du temps ne répond pas.');
  }
}

/** Cours, événements Google et séances des autres plans sur [from, to]. */
async function readBusy(
  { env, userId, google, background }: Request,
  p: {
    from: number;
    to: number;
    tz: string;
    plan: { id: string; eventIds: Set<string> } | null;
    /** Trajets à prévoir autour des événements qui ont un lieu (minutes). */
    travelMinutes: number;
  },
): Promise<{ busy: BusyInterval[]; trips: Interval[]; coursesIssue: CoursesIssue | null }> {
  const { from, to, tz, plan } = p;
  const inRange = (i: Interval) => i.start < to && i.end > from;
  const at = (value: string) =>
    value.length === 10 ? startOfLocalDay(value, tz) : Date.parse(value);
  // Un trajet peut commencer ou finir hors de la période (services/agenda.ts).
  const margin = p.travelMinutes > 0 ? 86400_000 : 0;
  const [listed, courses, sessions] = await Promise.all([
    google
      ? readCalendar(env, userId, (token) =>
          listAllEvents(token, {
            timeMin: new Date(from - margin).toISOString(),
            timeMax: new Date(to + margin).toISOString(),
          }),
        )
      : null,
    coursesAround(env, userId, { from, to }, tz, background),
    listSessionsBetween(env.DB, userId, from, to, plan?.id),
  ]);
  requireCourses(courses);
  const events = (listed ?? []).filter(
    (e) => e.busy && !plan?.eventIds.has(e.id) && !cancelledCourseOf(e, courses.cancelled),
  );
  const busy: BusyInterval[] = [
    ...courses.busy.map((c) => ({
      start: c.start,
      end: c.end,
      kind: 'course' as const,
      label: c.subject,
    })),
    ...events.map((e) => ({
      start: at(e.start),
      end: at(e.end),
      kind: 'event' as const,
      label: e.title,
    })),
    ...sessions.map((t) => ({ ...sessionInterval(t), kind: 'session' as const, label: t.title })),
  ];
  return {
    busy: busy.filter(inRange),
    trips: computeTravel({
      events,
      courses: courses.busy,
      minutes: p.travelMinutes,
      timezone: tz,
    }).filter(inRange),
    coursesIssue: courses.issue,
  };
}

const eventIdsOf = (sessions: TaskRow[]) => new Set(sessions.map((s) => sessionEventId(s.id)));

/** Créneaux libres et temps occupé entre maintenant et le contrôle, sur les `REVISION_WINDOW_DAYS` derniers jours. */
export async function getAvailability(
  request: Request,
  examDate: string,
  planId: string | undefined,
): Promise<RevisionAvailability> {
  const { env, userId } = request;
  const settings = await getSettings(env.DB, userId);
  const tz = settings.timezone;
  const from = Math.max(Date.now(), startOfLocalDay(addDays(examDate, -REVISION_WINDOW_DAYS), tz));
  const to = startOfLocalDay(examDate, tz);
  const ai = await getAiSettings(env.DB, userId);
  const keyless = ai?.provider === AI_KEYLESS_PROVIDER;
  const aiInfo = { aiLinked: ai !== null && !keyless, ...(keyless ? { aiKeyless: true } : {}) };
  if (to <= from) return { timezone: tz, slots: [], busy: [], coursesIssue: null, ...aiInfo };
  const own = planId ? await listSessions(env.DB, userId, planId) : [];
  const { busy, trips, coursesIssue } = await readBusy(request, {
    from,
    to,
    tz,
    plan: planId ? { id: planId, eventIds: eventIdsOf(own) } : null,
    travelMinutes: settings.travelMinutes,
  });
  return {
    timezone: tz,
    // Aucune séance proposée pendant un trajet ; on peut tout de même y en placer une.
    slots: computeFreeSlots({ from, to, busy: [...busy, ...trips], rules: settings }).map(toSlot),
    busy: busy.map((b) => ({ ...toSlot(b), kind: b.kind, label: b.label })),
    coursesIssue,
    ...aiInfo,
  };
}

/** Dernière vérification avant d'enregistrer : chaque séance est-elle toujours libre ? */
async function assertFree(
  request: Request,
  examDate: string,
  tz: string,
  sessions: { index: number; time: SessionTime; others: SessionTime[] }[],
  plan: { id: string; eventIds: Set<string> } | null,
): Promise<void> {
  if (sessions.length === 0) return;
  const from = Math.min(...sessions.map((s) => s.time.start));
  const to = Math.max(...sessions.map((s) => s.time.end));
  const problemsWith = (busy: BusyTime[]) =>
    sessions.flatMap(({ index, time, others }) => {
      const message = revisionSessionProblem(toSlot(time), {
        examDate,
        timezone: tz,
        busy,
        others: others.map(toSlot),
        now: Date.now() - LATE_MS,
      });
      return message ? [{ path: `sessions.${index}`, message }] : [];
    });
  const refuse = (issues: { path: string; message: string }[]) => {
    if (issues[0]) throw new HttpError(409, 'slot_busy', issues[0].message, undefined, issues);
  };
  // Les dates d'abord : une séance hors du plan ne fait pas lire l'emploi du temps d'une période lointaine.
  refuse(problemsWith([]));
  const { busy } = await readBusy(request, { from, to, tz, plan, travelMinutes: 0 });
  refuse(problemsWith(busy.map((b) => ({ ...toSlot(b), kind: b.kind, label: b.label }))));
}

interface SessionInput {
  start: string;
  minutes: number;
  objective?: string | null;
}

const toTime = (s: SessionInput): SessionTime => {
  const start = Date.parse(s.start);
  return { start, end: start + s.minutes * 60_000 };
};
const toNewSession = (s: SessionInput): NewSession => ({
  ...toTime(s),
  objective: s.objective || null,
});

const withSessions = async (
  { env, userId }: Request,
  plan: PlanRow,
  calendarError: string | null = null,
): Promise<PlanWithSessions> => ({
  plan: toPlan(plan),
  sessions: await listSessions(env.DB, userId, plan.id),
  calendarError,
});

/** Crée le plan d'un contrôle ; s'il existe déjà, il est renvoyé tel quel, sans rien ajouter. */
export async function createRevisionPlan(
  request: Request,
  exam: Exam,
  sessions: SessionInput[],
): Promise<PlanWithSessions & { created: boolean }> {
  const { env, userId } = request;
  const existing = await getPlanFor(env.DB, userId, exam.homeworkRef);
  if (existing) return { ...(await withSessions(request, existing)), created: false };
  const { timezone } = await getSettings(env.DB, userId);
  const times = sessions.map(toNewSession);
  await assertFree(
    request,
    exam.examDate,
    timezone,
    times.map((time, index) => ({ index, time, others: times.filter((o) => o !== time) })),
    null,
  );
  const state = request.google && (await usesCalendar(env, userId)) ? 'pending' : null;
  const created = await createPlan(env.DB, userId, exam, times, timezone, state);
  const plan = await getPlanFor(env.DB, userId, exam.homeworkRef);
  if (!plan) throw planNotFound();
  const error = created && state ? (await sendSessions(env, userId)).error : null;
  return { ...(await withSessions(request, plan, error)), created };
}

/**
 * Remplace les séances à faire du plan (et le contrôle, s'il a changé). Une séance laissée à la même heure n'est pas
 * revérifiée : un cours ajouté depuis ne bloque pas les autres modifications.
 */
export async function updateRevisionPlan(
  request: Request,
  planId: string,
  exam: Exam,
  sessions: (SessionInput & { id?: string })[],
): Promise<PlanWithSessions | null> {
  const { env, userId } = request;
  const plan = await getPlan(env.DB, userId, planId);
  if (!plan) throw planNotFound();
  if (exam.homeworkRef !== plan.homework_ref) {
    const other = await getPlanFor(env.DB, userId, exam.homeworkRef);
    if (other) throw new HttpError(409, 'plan_exists', 'Ce contrôle a déjà un plan de révision.');
  }
  const { timezone } = await getSettings(env.DB, userId);
  const current = await listSessions(env.DB, userId, planId);
  const open = new Map(current.filter((s) => s.status !== 'done').map((s) => [s.id, s]));
  const wanted = sessions.map((s) => ({ ...s, time: toTime(s) }));
  if (wanted.some((s) => s.id !== undefined && !open.has(s.id))) {
    throw new HttpError(409, 'session_changed', 'Ce plan a changé : rouvrez-le.');
  }
  const sameTime = (s: { id?: string; time: SessionTime }) => {
    const before = s.id ? open.get(s.id) : undefined;
    if (!before) return false;
    const { start, end } = sessionInterval(before);
    return start === s.time.start && end === s.time.end;
  };
  const examMoved = exam.examDate !== plan.exam_date;
  await assertFree(
    request,
    exam.examDate,
    timezone,
    wanted.flatMap((s, index) =>
      !examMoved && sameTime(s)
        ? []
        : [{ index, time: s.time, others: wanted.filter((o) => o !== s).map((o) => o.time) }],
    ),
    { id: planId, eventIds: eventIdsOf(current) },
  );
  const kept = new Set(wanted.flatMap((s) => s.id ?? []));
  // Un plan est tout entier dans Google Agenda, ou tout entier gardé dans Panel.
  const inCalendar = current.some((s) => s.calendar_state !== null);
  await updatePlan(
    env.DB,
    userId,
    plan,
    exam,
    {
      add: wanted.filter((s) => !s.id).map(toNewSession),
      move: wanted.flatMap((s) => (s.id && !sameTime(s) ? [{ id: s.id, ...s.time }] : [])),
      describe: wanted.flatMap(({ id, objective }) =>
        id && objective !== undefined && (objective || null) !== open.get(id)!.description
          ? [{ id, objective: objective || null }]
          : [],
      ),
      remove: [...open.keys()].filter((id) => !kept.has(id)),
    },
    timezone,
    inCalendar ? 'pending' : null,
  );
  const error = inCalendar && request.google ? (await sendSessions(env, userId)).error : null;
  const updated = await getPlan(env.DB, userId, planId);
  return updated && withSessions(request, updated, error);
}

/** Déplace une séance (feuille de l'agenda), avec les mêmes vérifications que la fenêtre du plan. */
export async function moveRevisionSession(
  request: Request,
  sessionId: string,
  input: { start: string; minutes: number },
): Promise<TaskRow> {
  const { env, userId } = request;
  const session = await getTask(env.DB, userId, sessionId);
  const plan = session?.plan_id ? await getPlan(env.DB, userId, session.plan_id) : null;
  if (!session || !plan) throw notFound('Séance introuvable');
  const { timezone } = await getSettings(env.DB, userId);
  const own = await listSessions(env.DB, userId, plan.id);
  const time = toTime(input);
  await assertFree(
    request,
    plan.exam_date,
    timezone,
    [
      {
        index: 0,
        time,
        others: own.filter((s) => s.id !== sessionId && s.status !== 'done').map(sessionInterval),
      },
    ],
    { id: plan.id, eventIds: eventIdsOf(own) },
  );
  await moveSessionStatement(env.DB, userId, sessionId, time, timezone).run();
  if (session.calendar_state) await sendSessions(env, userId);
  return (await getTask(env.DB, userId, sessionId))!;
}
