import { pickEdCourses, type CoursesIssue } from '@panel/shared';
import type { Bindings } from '../env';
import { getIdentity } from '../db/users';
import { EdError } from '../integrations/ecoledirecte';
import { getPronoteClient, setPronoteAllowedHosts } from '../integrations/pronote';
import { HttpError } from '../lib/http';
import { writeLog } from '../lib/logger';
import { enforceRateLimit } from '../lib/ratelimit';
import { addDays, localDateStr, mondayOf } from '../lib/time';
import { fetchEdCourses, readEdData } from './ed';
import {
  ED_CACHE_FRESH_MS,
  freshOrCopy,
  PRONOTE_CACHE_PREFIX,
  readEdCache,
  SCHOOL_API_LIMIT,
  writeEdCache,
  type EdCacheEntry,
} from './ed-cache';
import { pronoteEnabled, readPronoteData, withPronote } from './pronote';
import { localDate, toEdCourses } from './pronote-adapter';
import type { CancelledCourse } from './course-match';
import { busyCourses, cancelledCourses, type Interval, type RawCourse } from './slots';

/**
 * Cours de l'élève sélectionné, pour les créneaux libres. Même source que l'interface (École Directe, sinon
 * Pronote) et même cache que l'emploi du temps : une entrée `courses:{lundi}:{dimanche}` par semaine.
 */

/** Une copie plus ancienne n'est servie qu'en dernier recours, et signalée (`outdated`). */
const COPY_TRUSTED_MS = 86400_000;
/** Attente maximale de l'établissement sans copie fiable : au-delà, les cours sont dits indisponibles. */
const COLD_WAIT_MS = 8_000;

export type Background = (p: Promise<unknown>) => Promise<void>;

interface Week {
  start: string;
  end: string;
}
type WeekCourses = EdCacheEntry<RawCourse[]> | null;

export interface School {
  source: CoursesIssue['school'];
  needsReauth: boolean;
  studentId: number | null;
  /** Lit les cours du jour `start` au jour `end` inclus, pour l'élève réellement servi. */
  load: (
    start: string,
    end: string,
  ) => Promise<{
    courses: RawCourse[];
    studentId: number;
    /** Compte toujours rattaché : sinon la réponse n'est pas mise en cache. */
    linked: { sql: string; binds: unknown[] };
  }>;
}

/** Compte scolaire affiché par l'interface : École Directe s'il est rattaché, sinon Pronote. */
export async function findSchool(env: Bindings, userId: string): Promise<School | null> {
  const identity = await getIdentity(env.DB, userId, 'ecoledirecte');
  if (identity) {
    const data = await readEdData(env, identity).catch(() => null);
    const studentId = data?.selectedStudentId ?? null;
    return {
      source: 'ecoledirecte',
      needsReauth: !data || data.needsReauth === true,
      studentId,
      load: async (start, end) => {
        const raw = await fetchEdCourses(env, identity, data!, studentId!, start, end);
        return {
          courses: pickEdCourses(raw),
          studentId: studentId!,
          linked: {
            sql: 'EXISTS (SELECT 1 FROM identities WHERE id = ?)',
            binds: [identity.id],
          },
        };
      },
    };
  }
  if (!pronoteEnabled(env)) return null;
  const data = await readPronoteData(env, userId).catch(() => null);
  if (!data) return null;
  return {
    source: 'pronote',
    needsReauth: data.needsReauth === true,
    studentId: data.selectedStudentId,
    load: (start, end) => {
      setPronoteAllowedHosts(env.PRONOTE_ALLOWED_HOSTS);
      return withPronote(
        env,
        userId,
        async (session, ctx) => ({
          courses: toEdCourses(
            await getPronoteClient().lessons(session, localDate(start), localDate(end, true)),
          ),
          studentId: ctx.studentId,
          linked: {
            sql: 'EXISTS (SELECT 1 FROM pronote_accounts WHERE user_id = ? AND subject = ?)',
            binds: [userId, ctx.subject],
          },
        }),
        COLD_WAIT_MS,
      );
    },
  };
}

function weeksBetween(from: number, to: number, tz: string): Week[] {
  const weeks: Week[] = [];
  const last = localDateStr(to - 1, tz);
  for (let start = mondayOf(localDateStr(from, tz)); start <= last; start = addDays(start, 7))
    weeks.push({ start, end: addDays(start, 6) });
  return weeks;
}

const day = (value: unknown) => String(value ?? '').slice(0, 10);
const inWeek = (course: RawCourse, week: Week) =>
  day(course.start_date) <= week.end && day(course.end_date) >= week.start;

/** `p`, ou une erreur 502 après `COLD_WAIT_MS` (l'appel se termine alors en fond). */
async function withinColdWait<T>(p: Promise<T>, background: Background): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<'slow'>((resolve) => {
    timer = setTimeout(() => resolve('slow'), COLD_WAIT_MS);
  });
  try {
    const first = await Promise.race([p, slow]);
    if (first !== 'slow') return first;
    await background(p);
    throw new HttpError(502, 'timetable_timeout', 'L’emploi du temps tarde à répondre');
  } finally {
    clearTimeout(timer);
  }
}

/** Appelle l'établissement une seule fois pour toute la période, et range la réponse semaine par semaine. */
async function loadWeeks(
  env: Bindings,
  userId: string,
  school: School,
  weeks: Week[],
  background: Background,
): Promise<Map<string, WeekCourses>> {
  await enforceRateLimit(
    env.DB,
    `${school.source === 'pronote' ? 'pronote' : 'ed'}:api:${userId}`,
    SCHOOL_API_LIMIT.limit,
    SCHOOL_API_LIMIT.windowSec,
  );
  let loaded;
  try {
    loaded = await school.load(weeks[0]!.start, weeks[weeks.length - 1]!.end);
  } catch (err) {
    if (!(err instanceof EdError)) throw err;
    // Pronote journalise ses propres erreurs (services/pronote.ts).
    await writeLog(env.DB, {
      level: 'warn',
      category: 'sync',
      event: 'ed_courses_failed',
      userId,
      method: 'ecoledirecte',
      detail: { reason: err.code, edCode: err.edCode },
    });
    throw err.code === 'token_expired'
      ? new HttpError(409, 'reauth_required', 'Session École Directe expirée : reconnectez-vous')
      : new HttpError(502, 'ecoledirecte_error', 'École Directe est en erreur');
  }
  const { courses, studentId, linked } = loaded;
  const fetchedAt = Date.now();
  const byWeek = new Map(
    weeks.map((w) => [w.start, { data: courses.filter((c) => inWeek(c, w)), fetchedAt }]),
  );
  await background(
    Promise.all(
      weeks.map((w) =>
        writeEdCache(
          env,
          userId,
          studentId,
          cacheKey(school, w),
          byWeek.get(w.start)!.data,
          linked,
        ),
      ),
    ),
  );
  return byWeek;
}

const cacheKey = (school: School, week: Week) =>
  `${school.source === 'pronote' ? PRONOTE_CACHE_PREFIX : ''}courses:${week.start}:${week.end}`;

export interface BusyCourses {
  busy: (Interval & { subject: string })[];
  cancelled: CancelledCourse[];
  issue: CoursesIssue | null;
}

/** Heures de cours et cours annulés entre `from` et `to`. Ne lève pas d'erreur : `issue` dit ce qui manque. */
export async function readBusyCourses(
  env: Bindings,
  userId: string,
  school: School,
  p: { from: number; to: number; timezone: string; background: Background },
): Promise<BusyCourses> {
  const missing = (reason: CoursesIssue['reason']) => ({
    busy: [],
    cancelled: [],
    issue: { reason, school: school.source },
  });
  if (school.needsReauth) return missing('reauth');
  if (!school.studentId) return missing('student');
  const studentId = school.studentId;

  const weeks = weeksBetween(p.from, p.to, p.timezone);
  let courses: WeekCourses[] = await Promise.all(
    weeks.map((w) => readEdCache<RawCourse[]>(env, userId, studentId, cacheKey(school, w))),
  );
  const ageOf = (c: WeekCourses) => (c ? Date.now() - c.fetchedAt : Infinity);
  const old = weeks.filter((_, i) => ageOf(courses[i]!) >= ED_CACHE_FRESH_MS);
  if (old.length > 0) {
    const copies = courses;
    const fresh = loadWeeks(env, userId, school, old, p.background).then((loaded) =>
      weeks.map((w, i) => loaded.get(w.start) ?? copies[i]!),
    );
    try {
      courses = copies.every((c) => ageOf(c) < COPY_TRUSTED_MS)
        ? await freshOrCopy(copies, fresh, p.background)
        : await withinColdWait(fresh, p.background);
    } catch (err) {
      const code = err instanceof HttpError ? err.code : '';
      if (code === 'reauth_required') return missing('reauth');
      if (code === 'student_required') return missing('student');
      if (!code)
        await writeLog(env.DB, {
          level: 'error',
          category: 'sync',
          event: 'courses_unexpected_error',
          userId,
          detail: { error: String(err) },
        });
    }
  }

  const known = courses.filter((c) => c !== null);
  if (known.length === 0) return missing('unavailable');
  const oldest = Math.min(...known.map((c) => c.fetchedAt));
  const reason =
    known.length < courses.length
      ? 'partial'
      : Date.now() - oldest >= COPY_TRUSTED_MS
        ? 'outdated'
        : null;
  const raw = known.flatMap((c) => c.data);
  return {
    busy: busyCourses(raw, p.timezone),
    cancelled: cancelledCourses(raw, p.timezone),
    issue: reason && {
      reason,
      school: school.source,
      ...(reason === 'outdated' && { fetchedAt: new Date(oldest).toISOString() }),
    },
  };
}
