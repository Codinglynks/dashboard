/**
 * Plans de révision : temps disponible avant un contrôle, vérification des heures validées, création et suivi.
 * La répartition elle-même est une fonction pure partagée avec la fenêtre « Réviser » (@panel/shared,
 * revision-planner.ts).
 */
import {
  REVISION_WINDOW_DAYS,
  revisionSessionProblem,
  type BusyTime,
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
import { listBusyEvents } from '../integrations/google/calendar';
import type { Background } from '../lib/background';
import { HttpError, notFound } from '../lib/http';
import { addDays, startOfLocalDay } from '../lib/time';
import { readCalendar, sessionInterval, toSlot } from './agenda';
import { readSchoolHours } from './courses';
import { sendSessions, sessionEventId, usesCalendar } from './revision-calendar';
import { computeFreeSlots, type Interval } from './slots';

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

/** Cours, événements Google et séances des autres plans sur [from, to]. */
async function readBusy(
  { env, userId, google, background }: Request,
  from: number,
  to: number,
  tz: string,
  plan: { id: string; eventIds: Set<string> } | null,
): Promise<{ busy: BusyInterval[]; copyAt: number | null }> {
  const at = (value: string) =>
    value.length === 10 ? startOfLocalDay(value, tz) : Date.parse(value);
  const [events, school, sessions] = await Promise.all([
    google
      ? readCalendar(env, userId, (token) =>
          listBusyEvents(token, {
            timeMin: new Date(from).toISOString(),
            timeMax: new Date(to).toISOString(),
          }),
        )
      : null,
    readSchoolHours(env, userId, from, to, tz, background),
    listSessionsBetween(env.DB, userId, from, to, plan?.id),
  ]);
  return {
    busy: [
      ...(school?.courses ?? []).map((c) => ({
        start: c.start,
        end: c.end,
        kind: 'course' as const,
        label: c.subject,
      })),
      ...(events ?? [])
        .filter((e) => !plan?.eventIds.has(e.id))
        .map((e) => ({
          start: at(e.start),
          end: at(e.end),
          kind: 'event' as const,
          label: e.title,
        })),
      ...sessions.map((t) => ({ ...sessionInterval(t), kind: 'session' as const, label: t.title })),
    ],
    copyAt: school?.copyAt ?? null,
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
  const aiLinked = (await getAiSettings(env.DB, userId)) !== null;
  if (to <= from) return { timezone: tz, slots: [], busy: [], timetableAt: null, aiLinked };
  const own = planId ? await listSessions(env.DB, userId, planId) : [];
  const { busy, copyAt } = await readBusy(
    request,
    from,
    to,
    tz,
    planId ? { id: planId, eventIds: eventIdsOf(own) } : null,
  );
  return {
    timezone: tz,
    slots: computeFreeSlots({ from, to, busy, rules: settings }).map(toSlot),
    busy: busy.map((b) => ({ ...toSlot(b), kind: b.kind, label: b.label })),
    timetableAt: copyAt ? new Date(copyAt).toISOString() : null,
    aiLinked,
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
  const { busy } = await readBusy(request, from, to, tz, plan);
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
