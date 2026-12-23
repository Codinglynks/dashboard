import {
  addDays,
  localDateStr,
  mondayOf,
  normalizeTimetable,
  pickEdCourses,
  type RawTimetableItem,
} from '@panel/shared';
import { getIdentity, type IdentityRow } from '../db/users';
import type { Bindings } from '../env';
import { EdError, edGetCourses } from '../integrations/ecoledirecte';
import { getPronoteClient } from '../integrations/pronote';
import type { Background } from '../lib/background';
import { HttpError } from '../lib/http';
import { writeLog } from '../lib/logger';
import { enforceRateLimit } from '../lib/ratelimit';
import { type EdIdentityData, readEdData, saveEdToken, withRelogin } from './ed';
import { ED_CACHE_WAIT_MS, readEdCacheKeys, within, writeEdCache } from './ed-cache';
import { type PronoteAccountData, pronoteEnabled, readPronoteData, withPronote } from './pronote';
import { localDate, toEdCourses } from './pronote-adapter';
import type { Interval } from './slots';

/**
 * Heures de cours de l'élève affiché (École Directe, ou Pronote s'il est seul rattaché), pour les créneaux
 * libres. Lues par semaine entière, avec les copies de l'emploi du temps (services/ed-cache.ts) :
 * - copie de moins de `COURSES_FRESH_MS` : utilisée sans appeler l'établissement ;
 * - sinon l'établissement est appelé ; s'il ne répond pas, une copie plus ancienne sert, avec sa date ;
 * - sans copie, c'est une erreur : aucun créneau n'est proposé, il pourrait tomber pendant un cours.
 */
const COURSES_FRESH_MS = 3600_000;
/** Attente sans copie. Au-delà, l'appel se termine en fond : un nouvel essai trouve la copie. */
const COURSES_WAIT_MS = 5_000;
const COURSES_LIMIT = { limit: 60, windowSec: 600 };

/** Cours au format École Directe (`emploidutemps.awp`). */
type Course = RawTimetableItem & { typeCours?: unknown; dispense?: unknown };

export interface CourseHours extends Interval {
  subject: string;
}

export interface SchoolHours {
  courses: CourseHours[];
  /** Date de la copie utilisée faute de réponse de l'établissement (`null` : emploi du temps à jour). */
  copyAt: number | null;
}

interface School {
  studentId: number;
  cacheKey: (monday: string) => string;
  /** Lit ces semaines et les met en cache. `hasCopies` : une copie peut remplacer la réponse. */
  fetchWeeks: (mondays: string[], hasCopies: boolean) => Promise<Course[][]>;
}

const sunday = (monday: string) => addDays(monday, 6);

const timetableUnavailable = () =>
  new HttpError(502, 'timetable_unavailable', 'L’emploi du temps ne répond pas.');

function studentOf(data: EdIdentityData | PronoteAccountData): number {
  if (!data.selectedStudentId) throw new HttpError(409, 'student_required', 'Choisissez un élève');
  return data.selectedStudentId;
}

function edSchool(
  env: Bindings,
  identity: IdentityRow,
  data: EdIdentityData,
  background: Background,
): School {
  const userId = identity.user_id;
  const studentId = studentOf(data);
  const cacheKey = (monday: string) => `courses:${monday}:${sunday(monday)}`;
  const reauth = () =>
    new HttpError(409, 'reauth_required', 'Session École Directe expirée : reconnectez-vous');
  return {
    studentId,
    cacheKey,
    async fetchWeeks(mondays) {
      if (data.needsReauth) throw reauth();
      try {
        const answers = await withRelogin(env, identity, data, (token) =>
          Promise.all(mondays.map((m) => edGetCourses(token, studentId, m, sunday(m)))),
        );
        const token = answers.at(-1)?.token;
        if (token && token !== data.token) await saveEdToken(env, identity.id, token);
        const weeks = answers.map((r) => pickEdCourses(r.data));
        await background(
          Promise.all(
            weeks.map((week, i) =>
              writeEdCache(env, userId, studentId, cacheKey(mondays[i]!), week, {
                sql: 'EXISTS (SELECT 1 FROM identities WHERE id = ?)',
                binds: [identity.id],
              }),
            ),
          ),
        );
        return weeks as Course[][];
      } catch (err) {
        if (!(err instanceof EdError)) throw err;
        await writeLog(env.DB, {
          level: 'warn',
          category: 'sync',
          event: 'ed_timetable_failed',
          userId,
          method: 'ecoledirecte',
          detail: { reason: err.code, edCode: err.edCode },
        });
        throw err.code === 'token_expired' ? reauth() : timetableUnavailable();
      }
    },
  };
}

function pronoteSchool(
  env: Bindings,
  userId: string,
  data: PronoteAccountData,
  background: Background,
): School {
  const cacheKey = (monday: string) => `pronote:courses:${monday}:${sunday(monday)}`;
  return {
    studentId: studentOf(data),
    cacheKey,
    async fetchWeeks(mondays, hasCopies) {
      // Élève et compte réellement servis (relus sous verrou), comme dans routes/pronote.ts.
      let served = { studentId: 0, subject: '' };
      const weeks = await withPronote(
        env,
        userId,
        async (session, ctx) => {
          served = ctx;
          const list: Course[][] = [];
          // Une session Pronote n'accepte qu'une requête à la fois.
          for (const m of mondays) {
            const lessons = await getPronoteClient().lessons(
              session,
              localDate(m),
              localDate(sunday(m), true),
            );
            list.push(toEdCourses(lessons));
          }
          return list;
        },
        hasCopies ? 0 : COURSES_WAIT_MS,
      );
      await background(
        Promise.all(
          weeks.map((week, i) =>
            writeEdCache(env, userId, served.studentId, cacheKey(mondays[i]!), week, {
              sql: 'EXISTS (SELECT 1 FROM pronote_accounts WHERE user_id = ? AND subject = ?)',
              binds: [userId, served.subject],
            }),
          ),
        ),
      );
      return weeks;
    },
  };
}

/** Compte scolaire affiché : École Directe s'il est rattaché, sinon Pronote. */
async function openSchool(
  env: Bindings,
  userId: string,
  background: Background,
): Promise<School | null> {
  const identity = await getIdentity(env.DB, userId, 'ecoledirecte');
  if (identity) return edSchool(env, identity, await readEdData(env, identity), background);
  if (!pronoteEnabled(env)) return null;
  const data = await readPronoteData(env, userId);
  return data && pronoteSchool(env, userId, data, background);
}

/** Un cours annulé, une dispense ou un congé laissent l'élève libre. */
function isAttended(course: Course): boolean {
  const cancelled = [true, 1, '1', 'true'].includes(course.isAnnule as boolean | number | string);
  return (
    !cancelled &&
    !(Number(course.dispense) > 0) &&
    !/^cong/i.test(typeof course.typeCours === 'string' ? course.typeCours : '')
  );
}

/** Lundis des semaines locales qui touchent [from, to]. */
function mondaysBetween(from: number, to: number, tz: string): string[] {
  const mondays: string[] = [];
  const last = mondayOf(localDateStr(to - 1, tz));
  for (let m = mondayOf(localDateStr(from, tz)); m <= last; m = addDays(m, 7)) mondays.push(m);
  return mondays;
}

/** Heures de cours sur [from, to] ; `null` sans compte scolaire rattaché. */
export async function readSchoolHours(
  env: Bindings,
  userId: string,
  from: number,
  to: number,
  tz: string,
  background: Background,
): Promise<SchoolHours | null> {
  const school = await openSchool(env, userId, background);
  if (!school) return null;

  const mondays = mondaysBetween(from, to, tz);
  const copies = await readEdCacheKeys<Course[]>(
    env,
    userId,
    school.studentId,
    mondays.map(school.cacheKey),
  );
  const copyOf = (monday: string) => copies.get(school.cacheKey(monday));
  const weeks = new Map(mondays.map((m) => [m, copyOf(m)?.data ?? []]));
  const stale = mondays.filter((m) => Date.now() - (copyOf(m)?.fetchedAt ?? 0) >= COURSES_FRESH_MS);
  let copyAt: number | null = null;

  if (stale.length > 0) {
    const hasCopies = stale.every(copyOf);
    try {
      await enforceRateLimit(
        env.DB,
        `courses:${userId}`,
        COURSES_LIMIT.limit,
        COURSES_LIMIT.windowSec,
      );
      const fresh = school.fetchWeeks(stale, hasCopies);
      const answer = await within(fresh, hasCopies ? ED_CACHE_WAIT_MS : COURSES_WAIT_MS);
      if (!answer) {
        await background(fresh);
        throw timetableUnavailable();
      }
      stale.forEach((m, i) => weeks.set(m, answer.data[i] ?? []));
    } catch (err) {
      if (!hasCopies) throw err;
      copyAt = Math.min(...stale.map((m) => copyOf(m)!.fetchedAt));
    }
  }

  const courses = normalizeTimetable([...weeks.values()].flat().filter(isAttended), tz)
    .map((c) => ({ start: Date.parse(c.start), end: Date.parse(c.end), subject: c.subject }))
    .filter((c) => c.end > from && c.start < to);
  return { courses, copyAt };
}
