import type { EdGradeInfo, EdStatus } from '@panel/shared';
import type { Bindings } from '../env';
import { getSyncState, setSyncState } from '../db/sync';
import {
  getIdentity,
  getIdentityBySubject,
  identityContext,
  replaceIdentityData,
  type IdentityRow,
} from '../db/users';
import {
  EdError,
  edLogin,
  edFetchGrades,
  edFetchHomework,
  edGetCourses,
  type EdAccount,
  type EdGrade,
  type EdHomework,
  type EdStudent,
  type FaToken,
} from '../integrations/ecoledirecte';
import { decryptJson, encryptJson } from '../lib/crypto';
import { HttpError } from '../lib/http';
import { writeLog } from '../lib/logger';

/** Identifiants enregistrés à la demande de l'utilisateur (case « Enregistrer le mot de passe »). */
export interface EdSavedCredentials {
  identifiant: string;
  password: string;
}

/**
 * Contenu chiffré (AES-GCM, ENCRYPTION_KEY) de l'identité `ecoledirecte`. Le mot de passe n'y figure que
 * si l'utilisateur l'a explicitement demandé (`credentials`, opt-in), pour la reconnexion automatique.
 */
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
  credentials?: EdSavedCredentials;
}

export const gradeContext = (userId: string) => `ed-grade:${userId}`;

export async function readEdData(env: Bindings, identity: IdentityRow): Promise<EdIdentityData> {
  if (!identity.data_enc) throw new Error('Identité École Directe sans données');
  return decryptJson<EdIdentityData>(env, identityContext(identity), identity.data_enc);
}

/** Identifiant de l'identité : les numéros d'École Directe ne sont pas garantis uniques entre élèves et familles. */
export const edSubject = (account: Pick<EdAccount, 'id' | 'accountType'>) =>
  `${account.accountType}:${account.id}`;

/**
 * Identité rattachée à ce compte École Directe. Les anciennes lignes n'ont que le numéro : elles ne sont
 * reconnues que si le type de compte enregistré est le même, et sont alors mises à jour.
 */
export async function findEdIdentity(
  env: Bindings,
  account: EdAccount,
): Promise<IdentityRow | null> {
  const subject = edSubject(account);
  const identity = await getIdentityBySubject(env.DB, 'ecoledirecte', subject);
  if (identity) return identity;
  const legacy = await getIdentityBySubject(env.DB, 'ecoledirecte', String(account.id));
  if (!legacy) return null;
  const data = await readEdData(env, legacy).catch(() => null);
  if (data?.accountType !== account.accountType) return null;
  await env.DB.prepare('UPDATE identities SET provider_subject = ? WHERE id = ?')
    .bind(subject, legacy.id)
    .run();
  return { ...legacy, provider_subject: subject };
}

const MAX_UPDATE_ATTEMPTS = 8;

/** Les données ont été modifiées sans arrêt par d'autres requêtes pendant la mise à jour. */
class EdUpdateConflict extends Error {}

/**
 * Modifie les données d'une identité à partir de leur version EN BASE, et seulement si personne ne les a
 * changées entre-temps (sinon on relit et on recommence). Un appel École Directe dure plusieurs secondes :
 * réécrire la copie lue à son début ferait revenir un mot de passe oublié pendant ce temps.
 * `change` reçoit `undefined` si les données sont illisibles et retourne `null` pour ne rien écrire.
 */
export async function updateEdData(
  env: Bindings,
  identityId: string,
  change: (current: EdIdentityData | undefined) => EdIdentityData | null,
): Promise<EdIdentityData | null> {
  for (let attempt = 0; attempt < MAX_UPDATE_ATTEMPTS; attempt++) {
    const row = await env.DB.prepare(
      'SELECT user_id, provider, data_enc FROM identities WHERE id = ?',
    )
      .bind(identityId)
      .first<Pick<IdentityRow, 'user_id' | 'provider' | 'data_enc'>>();
    if (!row) return null;
    const current = row.data_enc
      ? await decryptJson<EdIdentityData>(env, identityContext(row), row.data_enc).catch(
          () => undefined,
        )
      : undefined;
    const next = change(current);
    if (!next) return null;
    const enc = await encryptJson(env, identityContext(row), next);
    if (await replaceIdentityData(env.DB, identityId, row.data_enc, enc)) return next;
  }
  throw new EdUpdateConflict('Identité École Directe modifiée en parallèle');
}

/** Enregistre le jeton renouvelé par École Directe, sans toucher au reste. */
export async function saveEdToken(env: Bindings, identityId: string, token: string): Promise<void> {
  try {
    await updateEdData(env, identityId, (current) =>
      current ? { ...current, token, tokenAt: Math.floor(Date.now() / 1000) } : null,
    );
  } catch (err) {
    // Trop de lectures en parallèle : l'une d'elles vient d'enregistrer un jeton tout aussi récent.
    if (!(err instanceof EdUpdateConflict)) throw err;
  }
}

/** Le jeton `token` a expiré : une saisie est nécessaire, sauf s'il a été remplacé entre-temps. */
export async function markEdExpired(
  env: Bindings,
  identityId: string,
  token: string,
): Promise<void> {
  await updateEdData(env, identityId, (current) =>
    current && current.token === token ? { ...current, needsReauth: true } : null,
  );
}

/**
 * Construit les données d'identité à partir d'une connexion réussie. `credentials` : identifiants à
 * enregistrer (opt-in) ; absent, aucun mot de passe n'est conservé.
 */
export function buildEdData(
  account: EdAccount,
  token: string,
  fa: FaToken | undefined,
  previous?: EdIdentityData,
  credentials?: EdSavedCredentials,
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
    ...(credentials ? { credentials } : {}),
  };
}

/**
 * Reconnexion automatique avec le mot de passe enregistré (opt-in), quand le jeton a expiré. Le jeton
 * « appareil de confiance » évite le QCM. Retourne les nouvelles données (déjà enregistrées), ou `null`
 * si une saisie est nécessaire (QCM, École Directe indisponible…).
 * Identifiants refusés : ils sont oubliés, pour ne pas verrouiller le compte par des essais répétés.
 */
export async function reloginEd(
  env: Bindings,
  identity: IdentityRow,
  data: EdIdentityData,
): Promise<EdIdentityData | null> {
  const credentials = data.credentials;
  if (!credentials) return null;
  try {
    const result = await edLogin(credentials.identifiant, credentials.password, {
      fa: data.fa ? [data.fa] : [],
    });
    if (
      result.kind !== 'ok' ||
      edSubject(result.account) !== edSubject({ id: data.accountId, accountType: data.accountType })
    ) {
      return null;
    }
    // `current.credentials` : le mot de passe a pu être oublié pendant la reconnexion.
    const next = await updateEdData(env, identity.id, (current) =>
      buildEdData(result.account, result.token, data.fa, current ?? data, current?.credentials),
    );
    if (!next) return null;
    await writeLog(env.DB, {
      level: 'info',
      category: 'sync',
      event: 'ed_auto_relogin',
      userId: identity.user_id,
      method: 'ecoledirecte',
    });
    return next;
  } catch (err) {
    if (err instanceof EdError && err.code === 'bad_credentials') {
      await updateEdData(env, identity.id, (current) =>
        current?.credentials?.password === credentials.password
          ? { ...current, credentials: undefined }
          : null,
      );
      await writeLog(env.DB, {
        level: 'warn',
        category: 'sync',
        event: 'ed_auto_relogin_refused',
        userId: identity.user_id,
        method: 'ecoledirecte',
      });
      return null;
    }
    if (err instanceof EdError) return null;
    throw err;
  }
}

/** Oublie le mot de passe enregistré. */
export async function forgetEdPassword(env: Bindings, userId: string): Promise<void> {
  const identity = await getIdentity(env.DB, userId, 'ecoledirecte');
  if (!identity) return;
  await updateEdData(env, identity.id, (current) =>
    current?.credentials ? { ...current, credentials: undefined } : null,
  );
}

export class EdSyncError extends Error {
  constructor(
    public code: 'not_linked' | 'reauth_required' | 'student_required' | 'ed_error',
    public detail?: string,
  ) {
    super(code);
  }
}

export interface EdSyncResult {
  homework: number;
  grades: number;
  /** Notes absentes de la synchro précédente du même élève (vide à la première). */
  newGrades: EdGrade[];
  /** Devoirs à venir absents des synchros précédentes du même élève (vide à la première). */
  newHomework: EdHomework[];
}

/** `sync_state.meta` d'École Directe. */
interface EdSyncMeta {
  studentId?: number;
  /** Devoirs à venir déjà connus : identifiant et échéance. Absent avant l'ajout de l'alerte. */
  homework?: Record<string, string>;
}

const MAX_GRADES = 80;

/**
 * Enregistre les notes d'un élève pour un utilisateur (des devoirs, seuls l'identifiant et l'échéance sont gardés).
 * Commun à la synchro serveur (relais) et à l'import envoyé par le navigateur.
 */
export async function persistEdImport(
  env: Bindings,
  userId: string,
  studentId: number,
  homework: EdHomework[],
  grades: EdGrade[],
): Promise<EdSyncResult> {
  // Les devoirs ne sont plus copiés en tâches : le Cahier de textes les affiche en direct, et une tâche
  // dérivée n'est créée qu'à la demande, pour planifier un devoir (POST /homework/:id/task).
  // Le contenu des notes est chiffré : le tri et la purge se font donc ici, après déchiffrement.
  const statements: D1PreparedStatement[] = [];
  const updatedAt = new Date().toISOString();
  const known = await readGrades(env, userId);
  const knownRefs = new Set(known.map((g) => g.ref));
  // Les plus récentes d'abord : au-delà de MAX_GRADES, ce sont les anciennes qui ne sont pas gardées.
  const kept = [...grades].sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_GRADES);
  for (const g of kept) {
    const data: StoredGrade = {
      subject: g.subject,
      title: g.title,
      date: g.date,
      value: g.value,
      outOf: g.outOf,
      coef: g.coef,
      classAvg: g.classAverage,
      skills: g.skills,
    };
    statements.push(
      env.DB.prepare(
        `INSERT INTO ed_grades (user_id, ref, student_id, data_enc, updated_at) SELECT ?, ?, ?, ?, ?
          WHERE EXISTS (SELECT 1 FROM identities WHERE user_id = ? AND provider = 'ecoledirecte')
         ON CONFLICT (user_id, ref) DO UPDATE SET data_enc = excluded.data_enc, updated_at = excluded.updated_at`,
      ).bind(
        userId,
        `${studentId}:${g.id}`,
        String(studentId),
        await encryptJson(env, gradeContext(userId), data),
        updatedAt,
        // Compte détaché pendant la synchronisation : rien n'est enregistré.
        userId,
      ),
    );
  }
  const stale = known.slice(MAX_GRADES);
  for (const g of stale) {
    statements.push(
      env.DB.prepare('DELETE FROM ed_grades WHERE user_id = ? AND ref = ?').bind(userId, g.ref),
    );
  }
  for (let i = 0; i < statements.length; i += 40) {
    await env.DB.batch(statements.slice(i, i + 40));
  }
  const previous = await getSyncState(env.DB, userId, 'ecoledirecte');
  const meta = JSON.parse(previous?.meta ?? '{}') as EdSyncMeta;
  const sameStudent = meta.studentId === studentId;
  const knownHomework = sameStudent ? meta.homework : undefined;
  const today = updatedAt.slice(0, 10);
  const upcoming = homework.filter((h) => h.dueDate >= today);
  // Un devoir retiré reste connu jusqu'à son échéance : s'il revient, il n'est pas annoncé deux fois.
  const seenHomework = Object.fromEntries([
    ...Object.entries(knownHomework ?? {}).filter(([, dueDate]) => dueDate >= today),
    ...upcoming.map((h) => [h.id, h.dueDate]),
  ]) as Record<string, string>;
  await setSyncState(env.DB, userId, 'ecoledirecte', {
    status: 'ok',
    meta: { studentId, homework: seenHomework } satisfies EdSyncMeta,
  });
  await writeLog(env.DB, {
    level: 'info',
    category: 'sync',
    event: 'ed_sync_ok',
    userId,
    method: 'ecoledirecte',
    detail: { homework: homework.length, grades: grades.length },
  });
  return {
    homework: homework.length,
    grades: grades.length,
    newGrades: sameStudent ? kept.filter((g) => !knownRefs.has(`${studentId}:${g.id}`)) : [],
    newHomework: knownHomework ? upcoming.filter((h) => !Object.hasOwn(knownHomework, h.id)) : [],
  };
}

/** Appel École Directe ; jeton expiré : une seule reconnexion avec le mot de passe enregistré, s'il y en a un. */
async function withRelogin<T>(
  env: Bindings,
  identity: IdentityRow,
  data: EdIdentityData,
  run: (token: string) => Promise<T>,
): Promise<T> {
  let token = data.token;
  try {
    try {
      return await run(token);
    } catch (err) {
      const relogged =
        err instanceof EdError && err.code === 'token_expired'
          ? await reloginEd(env, identity, data)
          : null;
      if (!relogged) throw err;
      token = relogged.token;
      return await run(token);
    }
  } catch (err) {
    if (err instanceof EdError && err.code === 'token_expired') {
      await markEdExpired(env, identity.id, token);
    }
    throw err;
  }
}

/**
 * Devoirs à venir (sans leur texte) de l'élève affiché, pour le rappel du soir. Liste vide si École Directe n'est
 * pas rattaché, doit être reconnecté ou ne répond pas : le rappel se limite alors aux tâches.
 */
export async function fetchUpcomingHomework(env: Bindings, userId: string): Promise<EdHomework[]> {
  const identity = await getIdentity(env.DB, userId, 'ecoledirecte');
  if (!identity) return [];
  const data = await readEdData(env, identity);
  const studentId = data.selectedStudentId;
  if (data.needsReauth || !studentId) return [];
  try {
    const result = await withRelogin(env, identity, data, (token) =>
      edFetchHomework(token, studentId, { maxDetailDays: 0 }),
    );
    await saveEdToken(env, identity.id, result.token);
    return result.homework;
  } catch (err) {
    // Limite d'appels atteinte, déjà journalisée.
    if (err instanceof HttpError && err.status === 429) return [];
    if (!(err instanceof EdError)) throw err;
    await writeLog(env.DB, {
      level: 'warn',
      category: 'sync',
      event: 'ed_reminder_failed',
      userId,
      method: 'ecoledirecte',
      detail: { reason: err.code, edCode: err.edCode },
    });
    return [];
  }
}

/** Cours bruts d'un élève (dates AAAA-MM-JJ incluses), pour les créneaux libres. */
export async function fetchEdCourses(
  env: Bindings,
  identity: IdentityRow,
  data: EdIdentityData,
  studentId: number,
  start: string,
  end: string,
): Promise<unknown> {
  const result = await withRelogin(env, identity, data, (token) =>
    edGetCourses(token, studentId, start, end),
  );
  if (result.token !== data.token) await saveEdToken(env, identity.id, result.token);
  return result.data;
}

/**
 * Synchro SERVEUR (nécessite un accès sortant à École Directe, donc un relais ED_API_BASE).
 * Les comptes rattachés en mode navigateur sont synchronisés par le navigateur (voir import).
 */
export async function syncEcoleDirecte(env: Bindings, userId: string): Promise<EdSyncResult> {
  const identity = await getIdentity(env.DB, userId, 'ecoledirecte');
  if (!identity) throw new EdSyncError('not_linked');
  const data = await readEdData(env, identity);
  if (data.needsReauth) throw new EdSyncError('reauth_required');
  if (!data.selectedStudentId) throw new EdSyncError('student_required');
  const studentId = data.selectedStudentId;

  try {
    const { hw, gr } = await withRelogin(env, identity, data, async (token) => {
      // Sans le texte des devoirs, inutilisé : trois sous-requêtes de moins par compte.
      const homework = await edFetchHomework(token, studentId, { maxDetailDays: 0 });
      return { hw: homework, gr: await edFetchGrades(homework.token, studentId) };
    });
    const result = await persistEdImport(env, userId, studentId, hw.homework, gr.grades);
    await saveEdToken(env, identity.id, gr.token);
    return result;
  } catch (err) {
    if (err instanceof EdError) {
      if (err.code === 'token_expired') {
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
      displayName: null,
      students: [],
      selectedStudentId: null,
      needsReauth: false,
      passwordSaved: false,
      lastSyncAt: null,
      lastStatus: null,
      lastError: null,
    };
  }
  const data = await readEdData(env, identity);
  const sync = await getSyncState(env.DB, userId, 'ecoledirecte');
  return {
    linked: true,
    displayName: data.displayName,
    students: data.students,
    selectedStudentId: data.selectedStudentId,
    needsReauth: data.needsReauth === true,
    passwordSaved: Boolean(data.credentials),
    lastSyncAt: sync?.last_sync_at ?? null,
    lastStatus: sync?.last_status ?? null,
    lastError: sync?.last_error ?? null,
  };
}

/** Contenu chiffré d'une ligne `ed_grades`. */
type StoredGrade = Omit<EdGradeInfo, 'ref'>;

/** Toutes les notes d'un utilisateur, déchiffrées, de la plus récente à la plus ancienne (sans date en dernier). */
async function readGrades(env: Bindings, userId: string): Promise<EdGradeInfo[]> {
  const rows = await env.DB.prepare('SELECT ref, data_enc FROM ed_grades WHERE user_id = ?')
    .bind(userId)
    .all<{ ref: string; data_enc: string }>();
  const grades = await Promise.all(
    rows.results.map(async (r) => {
      const data = await decryptJson<StoredGrade>(env, gradeContext(userId), r.data_enc);
      return { ...data, ref: r.ref, skills: data.skills ?? [] };
    }),
  );
  return grades.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}

export async function listGrades(
  env: Bindings,
  userId: string,
  limit = 20,
): Promise<EdGradeInfo[]> {
  return (await readGrades(env, userId)).slice(0, limit);
}
