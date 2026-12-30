import type { PronoteStatus } from '@panel/shared';
import { clearGradeGoalsStatement } from '../db/grade-goals';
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
  /** Rattaché par QR code. */
  qr?: boolean;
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
/**
 * Verrou d'un appel (une session Pronote n'accepte qu'une requête à la fois, dans l'ordre). Le bail est
 * renouvelé tant que l'appel tourne ; s'il n'est plus renouvelé (Worker arrêté), il expire seul.
 */
const LOCK_MS = 45_000;
const LOCK_RENEW_MS = 15_000;
const LOCK_WAIT_MS = 30_000;
/**
 * Attente entre deux essais du verrou, doublée à chaque essai : une dizaine de requêtes D1 au plus sur
 * 30 s (une invocation de Worker n'en a que 50 sur le plan gratuit).
 */
const LOCK_POLL_MS = { first: 250, max: 4_000 };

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

export const pronoteContext = (userId: string) => `pronote:${userId}`;
const sessionContext = (userId: string) => `pronote-session:${userId}`;

export async function readPronoteData(
  env: Bindings,
  userId: string,
): Promise<PronoteAccountData | null> {
  const row = await getRow(env, userId);
  return row ? decryptJson<PronoteAccountData>(env, pronoteContext(userId), row.data_enc) : null;
}

/**
 * Écritures faites sous verrou : elles ne passent que si le bail est toujours le nôtre, pour qu'un appel
 * dont le verrou a expiré n'écrase jamais un jeton plus récent. Renvoie faux si le bail est perdu.
 */
async function saveData(env: Bindings, lease: Lease, data: PronoteAccountData): Promise<boolean> {
  const enc = await encryptJson(env, pronoteContext(lease.userId), data);
  return lease.write((until) =>
    env.DB.prepare(
      'UPDATE pronote_accounts SET data_enc = ?, updated_at = ? WHERE user_id = ? AND lock_until = ?',
    )
      .bind(enc, new Date().toISOString(), lease.userId, until)
      .run(),
  );
}

async function saveSession(
  env: Bindings,
  lease: Lease,
  session: PronoteSession | null,
): Promise<boolean> {
  const enc = session
    ? await encryptJson(env, sessionContext(lease.userId), {
        saved: getPronoteClient().save(session),
        at: Date.now(),
      } satisfies StoredSession)
    : null;
  return lease.write((until) =>
    env.DB.prepare(
      'UPDATE pronote_accounts SET session_enc = ? WHERE user_id = ? AND lock_until = ?',
    )
      .bind(enc, lease.userId, until)
      .run(),
  );
}

/**
 * Élèves d'une connexion. L'identifiant Pronote d'une ressource n'est valable que pour la session qui l'a
 * donné : l'élève déjà connu (même ressource, sinon même nom) garde son identifiant numérique, et
 * `resourceId` est toujours celui de la dernière connexion.
 */
function studentsOf(login: PronoteLogin, previous: PronoteStudent[] = []): PronoteStudent[] {
  const taken = new Set<number>();
  const known = (r: PronoteLogin['resources'][number]) =>
    previous.find((s) => s.resourceId === r.id && !taken.has(s.id)) ??
    previous.find((s) => s.name === r.name && !taken.has(s.id));
  return login.resources.map((r) => {
    let id = known(r)?.id ?? numericId(r.id);
    while (taken.has(id)) id = (id % 2_147_483_646) + 1;
    taken.add(id);
    return { id, name: r.name, className: r.className, resourceId: r.id };
  });
}

/** Données d'un compte après une connexion réussie (l'élève choisi est conservé s'il existe encore). */
export function buildPronoteData(
  login: PronoteLogin,
  previous?: PronoteAccountData | null,
): PronoteAccountData {
  const students = studentsOf(login, previous?.students);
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

const alreadyLinked = () =>
  new HttpError(
    409,
    'pronote_already_linked',
    'Ce compte Pronote est déjà rattaché à un autre utilisateur',
  );
const accountMismatch = () =>
  new HttpError(
    409,
    'pronote_account_mismatch',
    'Un autre compte Pronote est déjà rattaché ; détachez-le d’abord',
  );

/** Rattache (ou reconnecte) le compte Pronote d'un utilisateur, avec la session ouverte à la connexion. */
export async function storePronoteLogin(
  env: Bindings,
  userId: string,
  login: PronoteLogin,
  qr = false,
): Promise<'linked' | 'relinked'> {
  const subject = await pronoteSubject(login.credentials.url, login.credentials.username);
  const owner = await env.DB.prepare('SELECT user_id FROM pronote_accounts WHERE subject = ?')
    .bind(subject)
    .first<{ user_id: string }>();
  if (owner && owner.user_id !== userId) throw alreadyLinked();
  const existing = await getRow(env, userId);
  if (existing && existing.subject !== subject) throw accountMismatch();
  if (!existing) {
    const now = new Date().toISOString();
    const data = { ...buildPronoteData(login, null), qr };
    // Ligne déjà créée par un rattachement concurrent : revalidée sous le verrou ci-dessous. Compte déjà
    // pris par un autre utilisateur entre-temps (index unique sur `subject`) : 409.
    try {
      await env.DB.prepare(
        `INSERT INTO pronote_accounts (user_id, subject, data_enc, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO NOTHING`,
      )
        .bind(userId, subject, await encryptJson(env, pronoteContext(userId), data), now, now)
        .run();
    } catch (err) {
      if (!String(err).includes('UNIQUE')) throw err;
      throw alreadyLinked();
    }
  }
  // Reconnexion : sous le verrou, pour qu'un appel en cours ne réécrive pas l'ancien jeton par-dessus.
  await withLock(env, userId, LOCK_WAIT_MS, async (lease) => {
    const row = await getRow(env, userId);
    if (!row) throw new HttpError(404, 'pronote_not_linked', 'Pronote non rattaché');
    if (row.subject !== subject) throw accountMismatch();
    const previous = row
      ? await decryptJson<PronoteAccountData>(env, pronoteContext(userId), row.data_enc).catch(
          () => null,
        )
      : null;
    await saveData(env, lease, { ...buildPronoteData(login, previous), qr });
    await saveSession(env, lease, login.session);
  });
  return existing ? 'relinked' : 'linked';
}

export async function deletePronote(env: Bindings, userId: string): Promise<boolean> {
  const [r] = await env.DB.batch([
    env.DB.prepare('DELETE FROM pronote_accounts WHERE user_id = ?').bind(userId),
    clearGradeGoalsStatement(env.DB, userId, 'pronote'),
    env.DB.prepare('DELETE FROM evaluations_done WHERE user_id = ?').bind(userId),
  ]);
  return (r?.meta.changes ?? 0) > 0;
}

export async function selectPronoteStudent(
  env: Bindings,
  userId: string,
  studentId: number,
): Promise<void> {
  if (!(await getRow(env, userId)))
    throw new HttpError(404, 'pronote_not_linked', 'Pronote non rattaché');
  await withLock(env, userId, LOCK_WAIT_MS, async (lease) => {
    const data = await readPronoteData(env, userId);
    if (!data) throw new HttpError(404, 'pronote_not_linked', 'Pronote non rattaché');
    if (!data.students.some((s) => s.id === studentId))
      throw new HttpError(404, 'not_found', 'Élève introuvable');
    await saveData(env, lease, { ...data, selectedStudentId: studentId });
  });
}

export async function getPronoteStatus(env: Bindings, userId: string): Promise<PronoteStatus> {
  const data = await readPronoteData(env, userId).catch(() => null);
  if (!data) {
    return {
      linked: false,
      url: null,
      kind: null,
      username: null,
      qr: false,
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
    kind: data.credentials.kind,
    username: data.credentials.username,
    qr: data.qr === true,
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
    case 'qr_refused':
      return new HttpError(
        400,
        'pronote_qr_refused',
        'Pronote refuse ce QR code : vérifiez le code à 4 chiffres, ou générez un nouveau QR code (il n’est valable que quelques minutes).',
      );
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

/** Compte occupé par d'autres appels : réponse réessayable (le client réessaie après `Retry-After`). */
export function pronoteBusy(): HttpError {
  return new HttpError(
    503,
    'pronote_busy',
    'Pronote traite déjà d’autres demandes : réessayez dans un instant.',
    { 'Retry-After': '2' },
  );
}

/** Bail du verrou d'un compte : renouvelé pendant l'appel, il garde les écritures. */
interface Lease {
  userId: string;
  /** Exécute une écriture conditionnée au bail (`AND lock_until = ?`) ; faux si le bail est perdu. */
  write: (stmt: (until: number) => Promise<D1Result>) => Promise<boolean>;
}

async function withLock<T>(
  env: Bindings,
  userId: string,
  waitMs: number,
  run: (lease: Lease) => Promise<T>,
): Promise<T> {
  const deadline = Date.now() + waitMs;
  let until: number;
  let delay = LOCK_POLL_MS.first;
  for (;;) {
    const now = Date.now();
    const r = await env.DB.prepare(
      'UPDATE pronote_accounts SET lock_until = ? WHERE user_id = ? AND lock_until < ?',
    )
      .bind(now + LOCK_MS, userId, now)
      .run();
    if (r.meta.changes > 0) {
      until = now + LOCK_MS;
      break;
    }
    const left = deadline - Date.now();
    if (left <= 0) throw pronoteBusy();
    await sleep(Math.min(delay, left));
    delay = Math.min(delay * 2, LOCK_POLL_MS.max);
  }
  // Renouvellement et écritures passent dans le même ordre : une écriture voit toujours le bail courant.
  let queue: Promise<unknown> = Promise.resolve();
  let lost = false;
  const serial = <R>(op: () => Promise<R>): Promise<R> => {
    const next = queue.then(op, op);
    queue = next.catch(() => undefined);
    return next;
  };
  const lease: Lease = {
    userId,
    write: (stmt) =>
      serial(async () => {
        if (lost) return false;
        const r = await stmt(until);
        if (r.meta.changes === 0) lost = true;
        return !lost;
      }),
  };
  const timer = setInterval(() => {
    void serial(async () => {
      if (lost) return;
      const next = Date.now() + LOCK_MS;
      const r = await env.DB.prepare(
        'UPDATE pronote_accounts SET lock_until = ? WHERE user_id = ? AND lock_until = ?',
      )
        .bind(next, userId, until)
        .run();
      if (r.meta.changes > 0) until = next;
      else lost = true;
    }).catch(() => undefined);
  }, LOCK_RENEW_MS);
  try {
    return await run(lease);
  } finally {
    clearInterval(timer);
    await serial(() =>
      env.DB.prepare(
        'UPDATE pronote_accounts SET lock_until = 0 WHERE user_id = ? AND lock_until = ?',
      )
        .bind(userId, until)
        .run(),
    ).catch(() => undefined);
  }
}

export interface PronoteCallContext {
  userId: string;
  studentId: number;
  /** Compte Pronote servi : une copie n'est enregistrée que s'il est toujours rattaché. */
  subject: string;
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
  /** Attente maximale du verrou (0 : abandonner tout de suite si un autre appel tourne). */
  lockWaitMs = LOCK_WAIT_MS,
): Promise<T> {
  const row = await getRow(env, userId);
  if (!row) throw new HttpError(404, 'pronote_not_linked', 'Pronote non rattaché');
  const first = await decryptJson<PronoteAccountData>(env, pronoteContext(userId), row.data_enc);
  if (first.needsReauth) throw pronoteReauthRequired();
  if (!first.selectedStudentId) throw new HttpError(409, 'student_required', 'Choisissez un élève');

  return withLock(env, userId, lockWaitMs, (lease) => runPronote(env, lease, row, run));
}

/** Verrou repris par un autre appel : rien n'a été enregistré, la requête échoue (503). */
async function leaseLost(env: Bindings, userId: string): Promise<PronoteError> {
  await writeLog(env.DB, {
    level: 'warn',
    category: 'sync',
    event: 'pronote_lease_lost',
    userId,
    method: 'pronote',
  });
  return new PronoteError('unavailable', 'lease_lost');
}

async function runPronote<T>(
  env: Bindings,
  lease: Lease,
  row: PronoteRow,
  run: (session: PronoteSession, ctx: PronoteCallContext) => Promise<T>,
): Promise<T> {
  const userId = lease.userId;
  const client = getPronoteClient();
  try {
    // Relu sous verrou : un appel concurrent a pu renouveler le jeton et la session.
    const locked = (await getRow(env, userId)) ?? row;
    let data = await decryptJson<PronoteAccountData>(env, pronoteContext(userId), locked.data_enc);
    // Jeton refusé pendant l'attente du verrou : pas de nouvel essai avec ce jeton.
    if (data.needsReauth) throw pronoteReauthRequired();
    let student = data.students.find((s) => s.id === data.selectedStudentId);
    if (!student) throw new HttpError(409, 'student_required', 'Choisissez un élève');

    const fresh = async (): Promise<PronoteSession> => {
      let login: PronoteLogin;
      try {
        login = await client.loginToken(data.credentials);
      } catch (err) {
        if (err instanceof PronoteError && REAUTH_CODES.has(err.code)) {
          data = { ...data, needsReauth: true };
          await saveData(env, lease, data);
          await saveSession(env, lease, null);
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
      // Le jeton est à usage unique : le nouveau est enregistré tout de suite, avec les élèves du compte
      // relus (élève ajouté ou retiré, identifiants de ressource de cette session).
      data = { ...data, ...buildPronoteData(login, data), lastOkAt: data.lastOkAt };
      if (!(await saveData(env, lease, data))) throw await leaseLost(env, userId);
      const current = data.students.find((s) => s.id === data.selectedStudentId);
      if (!current) {
        await saveSession(env, lease, login.session);
        throw new HttpError(409, 'student_required', 'Choisissez un élève');
      }
      student = current;
      return login.session;
    };

    let session: PronoteSession | null = null;
    if (locked.session_enc) {
      const stored = await decryptJson<StoredSession>(
        env,
        sessionContext(userId),
        locked.session_enc,
      ).catch(() => null);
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
    const ctx = { userId, studentId: student.id, subject: locked.subject };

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
    const saved =
      (await saveSession(env, lease, session)) &&
      (await saveData(env, lease, { ...data, lastOkAt: new Date().toISOString() }));
    if (!saved) throw await leaseLost(env, userId);
    return result;
  } catch (err) {
    if (err instanceof PronoteError) {
      await saveSession(env, lease, null).catch(() => undefined);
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
  }
}
