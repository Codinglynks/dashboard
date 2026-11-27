import type { EdGradeInfo, EdStatus } from '@panel/shared';
import type { Bindings } from '../env';
import { getSettings } from '../db/settings';
import { getSyncState, setSyncState } from '../db/sync';
import { upsertImportedTaskStatement } from '../db/tasks';
import { getIdentity, updateIdentityData, type IdentityRow } from '../db/users';
import {
  EdError,
  edFetchGrades,
  edFetchHomework,
  type EdAccount,
  type EdGrade,
  type EdHomework,
  type EdStudent,
  type FaToken,
} from '../integrations/ecoledirecte';
import { decryptJson, encryptJson } from '../lib/crypto';
import { writeLog } from '../lib/logger';
import { zonedToUtcMs } from '../lib/time';

/** Contenu chiffré de l'identité `ecoledirecte`. Le mot de passe n'y figure JAMAIS. */
export interface EdIdentityData {
  token: string;
  tokenAt: number;
  /** Jeton « appareil de confiance » rendu après le QCM : évite le QCM lors d'une reconnexion. */
  fa?: FaToken;
  accountType: string;
  accountId: number;
  displayName: string;
  students: EdStudent[];
  selectedStudentId: number | null;
  needsReauth?: boolean;
  /**
   * `browser` : compte rattaché depuis le navigateur (identité NON vérifiée par le serveur, donc jamais
   * utilisable pour se connecter). Pas de jeton ED côté serveur : le navigateur envoie les données.
   */
  mode?: 'browser';
}

export async function readEdData(env: Bindings, identity: IdentityRow): Promise<EdIdentityData> {
  if (!identity.data_enc) throw new Error('Identité École Directe sans données');
  return decryptJson<EdIdentityData>(env.ENCRYPTION_KEY, identity.data_enc);
}

export async function saveEdData(
  env: Bindings,
  identity: IdentityRow,
  data: EdIdentityData,
): Promise<void> {
  await updateIdentityData(env.DB, identity.id, await encryptJson(env.ENCRYPTION_KEY, data));
}

/** Construit les données d'identité à partir d'une connexion réussie. */
export function buildEdData(
  account: EdAccount,
  token: string,
  fa: FaToken | undefined,
  previous?: EdIdentityData,
): EdIdentityData {
  const stillValid = previous?.students.some((s) => s.id === previous.selectedStudentId);
  const selected =
    previous && stillValid && account.students.some((s) => s.id === previous.selectedStudentId)
      ? previous.selectedStudentId
      : account.students.length === 1
        ? (account.students[0]?.id ?? null)
        : null;
  return {
    token,
    tokenAt: Math.floor(Date.now() / 1000),
    fa: fa ?? previous?.fa,
    accountType: account.accountType,
    accountId: account.id,
    displayName: account.displayName,
    students: account.students,
    selectedStudentId: selected,
    needsReauth: false,
  };
}

export class EdSyncError extends Error {
  constructor(
    public code:
      'not_linked' | 'reauth_required' | 'student_required' | 'ed_error' | 'browser_sync_required',
    public detail?: string,
  ) {
    super(code);
  }
}

export interface EdSyncResult {
  homework: number;
  grades: number;
}

const MAX_GRADES = 80;

/**
 * Enregistre devoirs (→ tâches dédoublonnées) et notes d'un élève pour un utilisateur.
 * Commun à la synchro serveur (relais) et à l'import envoyé par le navigateur.
 */
export async function persistEdImport(
  env: Bindings,
  userId: string,
  studentId: number,
  homework: EdHomework[],
  grades: EdGrade[],
): Promise<EdSyncResult> {
  const settings = await getSettings(env.DB, userId);
  const nowMs = Date.now();
  const statements: D1PreparedStatement[] = homework.map((h) => {
    const dueMs = zonedToUtcMs(h.dueDate, '23:59', settings.timezone);
    return upsertImportedTaskStatement(env.DB, userId, 'ecoledirecte', {
      sourceRef: `${studentId}:${h.id}`,
      title: `${h.subject} — devoir pour le ${h.dueDate.split('-').reverse().slice(0, 2).join('/')}`,
      description: h.content || null,
      dueAt: new Date(dueMs).toISOString(),
      priority: dueMs - nowMs < 2 * 86400_000 ? 'high' : 'normal',
      done: h.done,
    });
  });
  const updatedAt = new Date().toISOString();
  for (const g of grades.slice(0, MAX_GRADES)) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO ed_grades (user_id, ref, student_id, subject, title, date, value, out_of, coef, class_avg, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, ref) DO UPDATE SET subject = excluded.subject, title = excluded.title,
           date = excluded.date, value = excluded.value, out_of = excluded.out_of, coef = excluded.coef,
           class_avg = excluded.class_avg, updated_at = excluded.updated_at`,
      ).bind(
        userId,
        `${studentId}:${g.id}`,
        String(studentId),
        g.subject,
        g.title,
        g.date,
        g.value,
        g.outOf,
        g.coef,
        g.classAverage,
        updatedAt,
      ),
    );
  }
  for (let i = 0; i < statements.length; i += 40) {
    await env.DB.batch(statements.slice(i, i + 40));
  }
  await env.DB.prepare(
    `DELETE FROM ed_grades WHERE user_id = ? AND ref NOT IN
       (SELECT ref FROM ed_grades WHERE user_id = ? ORDER BY date DESC LIMIT ${MAX_GRADES})`,
  )
    .bind(userId, userId)
    .run();
  await setSyncState(env.DB, userId, 'ecoledirecte', { status: 'ok' });
  await writeLog(env.DB, {
    level: 'info',
    category: 'sync',
    event: 'ed_sync_ok',
    userId,
    method: 'ecoledirecte',
    detail: { homework: homework.length, grades: grades.length },
  });
  return { homework: homework.length, grades: grades.length };
}

/**
 * Synchro SERVEUR (nécessite un accès sortant à École Directe, donc un relais ED_API_BASE).
 * Les comptes rattachés en mode navigateur sont synchronisés par le navigateur (voir import).
 */
export async function syncEcoleDirecte(env: Bindings, userId: string): Promise<EdSyncResult> {
  const identity = await getIdentity(env.DB, userId, 'ecoledirecte');
  if (!identity) throw new EdSyncError('not_linked');
  const data = await readEdData(env, identity);
  if (data.mode === 'browser') throw new EdSyncError('browser_sync_required');
  if (data.needsReauth) throw new EdSyncError('reauth_required');
  if (!data.selectedStudentId) throw new EdSyncError('student_required');

  try {
    const hw = await edFetchHomework(data.token, data.selectedStudentId);
    const gr = await edFetchGrades(hw.token, data.selectedStudentId);
    const result = await persistEdImport(
      env,
      userId,
      data.selectedStudentId,
      hw.homework,
      gr.grades,
    );
    await saveEdData(env, identity, {
      ...data,
      token: gr.token,
      tokenAt: Math.floor(Date.now() / 1000),
    });
    return result;
  } catch (err) {
    if (err instanceof EdError) {
      if (err.code === 'token_expired') {
        await saveEdData(env, identity, { ...data, needsReauth: true });
        await setSyncState(env.DB, userId, 'ecoledirecte', {
          status: 'error',
          error: 'token_expired',
        });
        await writeLog(env.DB, {
          level: 'warn',
          category: 'sync',
          event: 'ed_token_expired',
          userId,
          method: 'ecoledirecte',
        });
        throw new EdSyncError('reauth_required');
      }
      await setSyncState(env.DB, userId, 'ecoledirecte', { status: 'error', error: err.code });
      await writeLog(env.DB, {
        level: 'error',
        category: 'sync',
        event: 'ed_sync_error',
        userId,
        method: 'ecoledirecte',
        detail: { reason: err.code, edCode: err.edCode },
      });
      throw new EdSyncError('ed_error', err.code);
    }
    throw err;
  }
}

export async function getEdStatus(env: Bindings, userId: string): Promise<EdStatus> {
  const identity = await getIdentity(env.DB, userId, 'ecoledirecte');
  if (!identity) {
    return {
      linked: false,
      mode: null,
      displayName: null,
      students: [],
      selectedStudentId: null,
      needsReauth: false,
      lastSyncAt: null,
      lastStatus: null,
      lastError: null,
    };
  }
  const data = await readEdData(env, identity);
  const sync = await getSyncState(env.DB, userId, 'ecoledirecte');
  return {
    linked: true,
    mode: data.mode === 'browser' ? 'browser' : 'server',
    displayName: data.displayName,
    students: data.students,
    selectedStudentId: data.selectedStudentId,
    needsReauth: data.needsReauth === true,
    lastSyncAt: sync?.last_sync_at ?? null,
    lastStatus: sync?.last_status ?? null,
    lastError: sync?.last_error ?? null,
  };
}

interface GradeRow {
  ref: string;
  subject: string;
  title: string | null;
  date: string | null;
  value: string | null;
  out_of: string | null;
  coef: string | null;
  class_avg: string | null;
}

export async function listGrades(
  db: D1Database,
  userId: string,
  limit = 20,
): Promise<EdGradeInfo[]> {
  const rows = await db
    .prepare('SELECT * FROM ed_grades WHERE user_id = ? ORDER BY date DESC LIMIT ?')
    .bind(userId, limit)
    .all<GradeRow>();
  return rows.results.map((r) => ({
    ref: r.ref,
    subject: r.subject,
    title: r.title,
    date: r.date,
    value: r.value,
    outOf: r.out_of,
    coef: r.coef,
    classAvg: r.class_avg,
  }));
}
