import type { PronoteStatus } from '@panel/shared';
import type { Bindings } from '../env';
import {
  getPronoteClient,
  PronoteError,
  type PronoteCredentials,
  type PronoteLogin,
  type PronoteSession,
  type SavedSession,
} from '../integrations/pronote';
import { decryptJson, encryptJson, sha256Hex } from '../lib/crypto';
import { HttpError } from '../lib/http';
import { writeLog } from '../lib/logger';
import { numericId } from './pronote-adapter';

/** Élève (ressource Pronote) : un seul pour un compte élève, les enfants pour un compte parent. */
export interface PronoteStudent {
  id: number;
  name: string;
  className?: string;
  resourceId: string;
}

/** Contenu chiffré d'un compte Pronote rattaché. Jamais de mot de passe : un jeton de reconnexion. */
export interface PronoteAccountData {
  credentials: PronoteCredentials;
  displayName: string;
  students: PronoteStudent[];
  selectedStudentId: number | null;
  needsReauth?: boolean;
  lastOkAt?: string;
}

interface PronoteRow {
  user_id: string;
  subject: string;
  data_enc: string;
  session_enc: string | null;
  lock_until: number;
}

interface StoredSession {
  saved: SavedSession;
  at: number;
}

/** Une session Pronote inactive expire vite : au-delà, on se reconnecte avec le jeton. */
const SESSION_REUSE_MS = 3 * 60_000;
/** Verrou d'un appel (une session Pronote n'accepte qu'une requête à la fois, dans l'ordre). */
const LOCK_MS = 45_000;
const LOCK_WAIT_MS = 30_000;

export function pronoteEnabled(env: Bindings): boolean {
  return env.DISABLE_PRONOTE?.trim().toLowerCase() !== 'true';
}

/** Identité d'un compte Pronote : un compte ne peut être rattaché qu'à un seul utilisateur Panel. */
export async function pronoteSubject(url: string, username: string): Promise<string> {
  return (await sha256Hex(`${url.toLowerCase()}\n${username.toLowerCase()}`)).slice(0, 40);
}

async function getRow(env: Bindings, userId: string): Promise<PronoteRow | null> {
  return env.DB.prepare(
    'SELECT user_id, subject, data_enc, session_enc, lock_until FROM pronote_accounts WHERE user_id = ?',
  )
    .bind(userId)
    .first<PronoteRow>();
}

export async function readPronoteData(
  env: Bindings,
  userId: string,
): Promise<PronoteAccountData | null> {
  const row = await getRow(env, userId);
  return row ? decryptJson<PronoteAccountData>(env.ENCRYPTION_KEY, row.data_enc) : null;
}

async function saveData(env: Bindings, userId: string, data: PronoteAccountData): Promise<void> {
  await env.DB.prepare('UPDATE pronote_accounts SET data_enc = ?, updated_at = ? WHERE user_id = ?')
    .bind(await encryptJson(env.ENCRYPTION_KEY, data), new Date().toISOString(), userId)
    .run();
}

async function saveSession(
  env: Bindings,
  userId: string,
  session: PronoteSession | null,
): Promise<void> {
  const enc = session
    ? await encryptJson(env.ENCRYPTION_KEY, {
        saved: getPronoteClient().save(session),
        at: Date.now(),
      } satisfies StoredSession)
    : null;
  await env.DB.prepare('UPDATE pronote_accounts SET session_enc = ? WHERE user_id = ?')
    .bind(enc, userId)
    .run();
}

function studentsOf(login: PronoteLogin): PronoteStudent[] {
  return login.resources.map((r) => ({
    id: numericId(r.id),
    name: r.name,
    className: r.className,
    resourceId: r.id,
  }));
}

/** Données d'un compte après une connexion réussie (l'élève choisi est conservé s'il existe encore). */
export function buildPronoteData(
  login: PronoteLogin,
  previous?: PronoteAccountData | null,
): PronoteAccountData {
  const students = studentsOf(login);
  const kept = students.some((s) => s.id === previous?.selectedStudentId)
    ? (previous?.selectedStudentId ?? null)
    : null;
  return {
    credentials: login.credentials,
    displayName: login.displayName,
    students,
    selectedStudentId: kept ?? (students.length === 1 ? (students[0]?.id ?? null) : null),
    needsReauth: false,
    lastOkAt: new Date().toISOString(),
  };
}

/** Rattache (ou reconnecte) le compte Pronote d'un utilisateur, avec la session ouverte à la connexion. */
export async function storePronoteLogin(
  env: Bindings,
  userId: string,
  login: PronoteLogin,
): Promise<'linked' | 'relinked'> {
  const subject = await pronoteSubject(login.credentials.url, login.credentials.username);
  const owner = await env.DB.prepare('SELECT user_id FROM pronote_accounts WHERE subject = ?')
    .bind(subject)
    .first<{ user_id: string }>();
  if (owner && owner.user_id !== userId) {
    throw new HttpError(
      409,
      'pronote_already_linked',
      'Ce compte Pronote est déjà rattaché à un autre utilisateur',
    );
  }
  const existing = await getRow(env, userId);
  if (existing && existing.subject !== subject) {
    throw new HttpError(
      409,
      'pronote_account_mismatch',
      'Un autre compte Pronote est déjà rattaché ; détachez-le d’abord',
    );
  }
  const previous = existing
    ? await decryptJson<PronoteAccountData>(env.ENCRYPTION_KEY, existing.data_enc).catch(() => null)
    : null;
  const data = buildPronoteData(login, previous);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO pronote_accounts (user_id, subject, label, data_enc, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET data_enc = excluded.data_enc, label = excluded.label,
       updated_at = excluded.updated_at`,
  )
    .bind(userId, subject, login.displayName, await encryptJson(env.ENCRYPTION_KEY, data), now, now)
    .run();
  await saveSession(env, userId, login.session);
  return existing ? 'relinked' : 'linked';
}

export async function deletePronote(env: Bindings, userId: string): Promise<boolean> {
  const r = await env.DB.prepare('DELETE FROM pronote_accounts WHERE user_id = ?')
    .bind(userId)
    .run();
  return r.meta.changes > 0;
}

export async function selectPronoteStudent(
  env: Bindings,
  userId: string,
  studentId: number,
): Promise<void> {
  const data = await readPronoteData(env, userId);
  if (!data) throw new HttpError(404, 'pronote_not_linked', 'Pronote non rattaché');
  if (!data.students.some((s) => s.id === studentId))
    throw new HttpError(404, 'not_found', 'Élève introuvable');
  await saveData(env, userId, { ...data, selectedStudentId: studentId });
}

export async function getPronoteStatus(env: Bindings, userId: string): Promise<PronoteStatus> {
  const data = await readPronoteData(env, userId).catch(() => null);
  if (!data) {
    return {
      linked: false,
      url: null,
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
  return {
    linked: true,
    url: data.credentials.url,
    displayName: data.displayName,
    students: data.students.map(({ id, name, className }) => ({ id, name, className })),
    selectedStudentId: data.selectedStudentId,
    needsReauth: data.needsReauth === true,
    // Reconnexion automatique par jeton : rien à ressaisir tant que Pronote l'accepte.
    passwordSaved: false,
    lastSyncAt: data.lastOkAt ?? null,
    lastStatus: data.lastOkAt ? 'ok' : null,
    lastError: null,
  };
}

// --- Erreurs -------------------------------------------------------------------------------------------

export function pronoteHttpError(err: PronoteError): HttpError {
  switch (err.code) {
    case 'bad_credentials':
      return new HttpError(401, 'invalid_credentials', 'Identifiants Pronote invalides');
    case 'double_auth':
      return new HttpError(
        409,
        'pronote_double_auth',
        'Ce compte Pronote demande une double authentification (code PIN ou appareil à enregistrer), que Panel ne prend pas encore en charge.',
      );
    case 'account_disabled':
      return new HttpError(403, 'pronote_account_disabled', 'Ce compte Pronote est désactivé');
    case 'access_denied':
      return new HttpError(
        403,
        'pronote_access_denied',
        'Pronote refuse l’accès à cet espace : vérifiez le type de compte (élève ou parent).',
      );
    case 'suspended_ip':
      return new HttpError(
        502,
        'pronote_suspended',
        'Pronote a provisoirement suspendu l’adresse du serveur. Réessayez plus tard.',
      );
    case 'rate_limited':
      return new HttpError(
        502,
        'pronote_rate_limited',
        'Pronote limite le nombre de requêtes : réessayez dans quelques minutes.',
      );
    case 'host_not_allowed':
      return new HttpError(
        400,
        'pronote_host_not_allowed',
        'Cette adresse n’est pas celle d’un espace Pronote accepté par cette instance (espaces en index‑education.net). Si votre établissement héberge Pronote lui-même, demandez à l’administrateur de l’ajouter.',
      );
    case 'unavailable':
      return new HttpError(
        502,
        'pronote_unavailable',
        'Pronote est indisponible ou l’adresse de l’espace est incorrecte',
      );
    default:
      return new HttpError(502, 'pronote_error', 'Réponse inattendue de Pronote');
  }
}

export function pronoteReauthRequired(): HttpError {
  return new HttpError(409, 'reauth_required', 'Session Pronote expirée : reconnectez-vous');
}

/** Erreurs de connexion qui demandent une nouvelle saisie du mot de passe. */
const REAUTH_CODES = new Set([
  'bad_credentials',
  'double_auth',
  'access_denied',
  'account_disabled',
]);

// --- Appels ---------------------------------------------------------------------------------------------

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function acquireLock(env: Bindings, userId: string): Promise<number> {
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const now = Date.now();
    const until = now + LOCK_MS;
    const r = await env.DB.prepare(
      'UPDATE pronote_accounts SET lock_until = ? WHERE user_id = ? AND lock_until < ?',
    )
      .bind(until, userId, now)
      .run();
    if (r.meta.changes > 0) return until;
    if (Date.now() > deadline) throw pronoteHttpError(new PronoteError('unavailable', 'busy'));
    await sleep(150);
  }
}

async function releaseLock(env: Bindings, userId: string, until: number): Promise<void> {
  await env.DB.prepare(
    'UPDATE pronote_accounts SET lock_until = 0 WHERE user_id = ? AND lock_until = ?',
  )
    .bind(userId, until)
    .run();
}

export interface PronoteCallContext {
  userId: string;
  studentId: number;
}

/**
 * Exécute des appels Pronote pour l'utilisateur, un seul à la fois par compte (verrou en base). La session
 * de l'appel précédent est réutilisée si elle est récente ; sinon (ou si Pronote l'a fermée) le serveur se
 * reconnecte avec le jeton de l'appareil, renouvelé à chaque connexion. Un jeton refusé marque le compte
 * « à reconnecter » (409 reauth_required, comme École Directe).
 */
export async function withPronote<T>(
  env: Bindings,
  userId: string,
  run: (session: PronoteSession, ctx: PronoteCallContext) => Promise<T>,
): Promise<T> {
  const row = await getRow(env, userId);
  if (!row) throw new HttpError(404, 'pronote_not_linked', 'Pronote non rattaché');
  const first = await decryptJson<PronoteAccountData>(env.ENCRYPTION_KEY, row.data_enc);
  if (first.needsReauth) throw pronoteReauthRequired();
  if (!first.selectedStudentId) throw new HttpError(409, 'student_required', 'Choisissez un élève');

  const until = await acquireLock(env, userId);
  const client = getPronoteClient();
  try {
    // Relu sous verrou : un appel concurrent a pu renouveler le jeton et la session.
    const locked = (await getRow(env, userId)) ?? row;
    let data = await decryptJson<PronoteAccountData>(env.ENCRYPTION_KEY, locked.data_enc);
    const student = data.students.find((s) => s.id === data.selectedStudentId);
    if (!student) throw new HttpError(409, 'student_required', 'Choisissez un élève');

    const fresh = async (): Promise<PronoteSession> => {
      let login: PronoteLogin;
      try {
        login = await client.loginToken(data.credentials);
      } catch (err) {
        if (err instanceof PronoteError && REAUTH_CODES.has(err.code)) {
          data = { ...data, needsReauth: true };
          await saveData(env, userId, data);
          await saveSession(env, userId, null);
          await writeLog(env.DB, {
            level: 'warn',
            category: 'sync',
            event: 'pronote_token_refused',
            userId,
            method: 'pronote',
            detail: { reason: err.code },
          });
          throw pronoteReauthRequired();
        }
        throw err;
      }
      // Le jeton est à usage unique : le nouveau est enregistré tout de suite.
      data = { ...data, credentials: login.credentials, displayName: login.displayName };
      await saveData(env, userId, data);
      return login.session;
    };

    let session: PronoteSession | null = null;
    if (locked.session_enc) {
      const stored = await decryptJson<StoredSession>(env.ENCRYPTION_KEY, locked.session_enc).catch(
        () => null,
      );
      if (stored && Date.now() - stored.at < SESSION_REUSE_MS) {
        try {
          session = client.restore(stored.saved);
        } catch {
          session = null;
        }
      }
    }
    const reused = session !== null;
    session ??= await fresh();
    client.useResource(session, student.resourceId);
    const ctx = { userId, studentId: student.id };

    let result: T;
    try {
      result = await run(session, ctx);
    } catch (err) {
      // Session réutilisée fermée par Pronote (expiration, numéro d'ordre) : une reconnexion, un essai.
      if (!reused || !(err instanceof PronoteError) || REAUTH_CODES.has(err.code)) throw err;
      if (err.code !== 'session_expired' && err.code !== 'unexpected') throw err;
      session = await fresh();
      client.useResource(session, student.resourceId);
      result = await run(session, ctx);
    }
    await saveSession(env, userId, session);
    await saveData(env, userId, { ...data, lastOkAt: new Date().toISOString() });
    return result;
  } catch (err) {
    if (err instanceof PronoteError) {
      await saveSession(env, userId, null).catch(() => undefined);
      await writeLog(env.DB, {
        level: 'warn',
        category: 'sync',
        event: 'pronote_data_failed',
        userId,
        method: 'pronote',
        detail: { reason: err.code, detail: err.detail },
      });
      throw pronoteHttpError(err);
    }
    throw err;
  } finally {
    await releaseLock(env, userId, until);
  }
}
