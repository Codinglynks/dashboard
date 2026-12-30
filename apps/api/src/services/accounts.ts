import type { Role } from '@panel/shared';
import type { Bindings } from '../env';
import {
  getIdentity,
  getIdentityBySubject,
  getUser,
  identityContext,
  insertIdentityStatement,
  insertUserStatement,
  isUniqueViolation,
  replaceIdentityData,
  updateIdentityData,
  type IdentityRow,
} from '../db/users';
import {
  decryptJson,
  dummyHash,
  encryptJson,
  hashPassword,
  randomId,
  verifyPassword,
} from '../lib/crypto';
import { badRequest, conflict } from '../lib/http';
import { verifyTotp } from '../lib/totp';
import { removeAllTrustedDevices } from './trusted-devices';

export type LoginMethod = 'password' | 'google' | 'ecoledirecte';

/** Contenu chiffré de l'identité `password`. */
export interface PasswordData {
  hash: string;
  /** `skipLogin` (comptes admin) : le code n'est plus demandé à la connexion, seulement par le panel Admin. */
  totp?: { secret: string; enabled: boolean; lastStep?: number; skipLogin?: boolean };
}

export async function readPasswordData(
  env: Bindings,
  identity: IdentityRow,
): Promise<PasswordData> {
  if (!identity.data_enc) throw new Error('Identité password sans données');
  return decryptJson<PasswordData>(env, identityContext(identity), identity.data_enc);
}

export async function savePasswordData(
  env: Bindings,
  identity: IdentityRow,
  data: PasswordData,
): Promise<void> {
  await updateIdentityData(
    env.DB,
    identity.id,
    await encryptJson(env, identityContext(identity), data),
  );
}

/** Crée un compte avec une identité `password`, atomiquement (batch). */
export async function createPasswordAccount(
  env: Bindings,
  input: { displayName: string; username: string; password: string; role: Role },
): Promise<string> {
  const userId = randomId();
  const data: PasswordData = { hash: await hashPassword(input.password) };
  try {
    await env.DB.batch([
      insertUserStatement(env.DB, { id: userId, displayName: input.displayName, role: input.role }),
      insertIdentityStatement(env.DB, {
        userId,
        provider: 'password',
        subject: input.username,
        label: input.username,
        dataEnc: await encryptJson(
          env,
          identityContext({ user_id: userId, provider: 'password' }),
          data,
        ),
      }),
    ]);
  } catch (err) {
    if (isUniqueViolation(err))
      throw conflict("Ce nom d'utilisateur est déjà pris", 'username_taken');
    throw err;
  }
  return userId;
}

/** Crée un compte dont la seule méthode de connexion est École Directe, atomiquement (batch). */
export async function createEdAccount(
  env: Bindings,
  input: { displayName: string; role: Role; subject: string; label: string; data: unknown },
): Promise<string> {
  const userId = randomId();
  try {
    await env.DB.batch([
      insertUserStatement(env.DB, { id: userId, displayName: input.displayName, role: input.role }),
      insertIdentityStatement(env.DB, {
        userId,
        provider: 'ecoledirecte',
        subject: input.subject,
        label: input.label,
        dataEnc: await encryptJson(
          env,
          identityContext({ user_id: userId, provider: 'ecoledirecte' }),
          input.data,
        ),
      }),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(ED_ALREADY_REGISTERED, 'ed_already_linked');
    throw err;
  }
  return userId;
}

export const ED_ALREADY_REGISTERED =
  'Ce compte École Directe est déjà rattaché à un compte Panel : connectez-vous avec École Directe.';

export interface PasswordAuthResult {
  userId: string;
  identity: IdentityRow;
  data: PasswordData;
  active: boolean;
}

/** Vérifie nom d'utilisateur + mot de passe. Temps de réponse égalisé si le compte n'existe pas. */
export async function authenticatePassword(
  env: Bindings,
  username: string,
  password: string,
): Promise<PasswordAuthResult | null> {
  const identity = await getIdentityBySubject(env.DB, 'password', username);
  if (!identity) {
    await verifyPassword(password, await dummyHash());
    return null;
  }
  const data = await readPasswordData(env, identity);
  if (!(await verifyPassword(password, data.hash))) return null;
  const user = await env.DB.prepare('SELECT active FROM users WHERE id = ?')
    .bind(identity.user_id)
    .first<{ active: number }>();
  return {
    userId: identity.user_id,
    identity,
    data,
    active: user?.active === 1,
  };
}

export async function getPasswordIdentity(
  env: Bindings,
  userId: string,
): Promise<{ identity: IdentityRow; data: PasswordData } | null> {
  const identity = await getIdentity(env.DB, userId, 'password');
  if (!identity) return null;
  return { identity, data: await readPasswordData(env, identity) };
}

/**
 * Code TOTP à demander après la première étape de connexion : dès que la double authentification est active, sauf
 * pour un admin qui a désactivé cette demande (le panel Admin exige toujours son code).
 */
export async function loginNeedsTotp(env: Bindings, userId: string): Promise<boolean> {
  const totp = (await getPasswordIdentity(env, userId))?.data.totp;
  if (!totp?.enabled) return false;
  return !totp.skipLogin || (await getUser(env.DB, userId))?.role !== 'admin';
}

const totpReused = () => badRequest('Ce code a déjà servi : attendez le suivant.', 'totp_reused');

/**
 * Vérifie un code TOTP du compte connecté et le consomme (un code ne sert qu'une fois). `patch` modifie les
 * réglages TOTP dans la même écriture.
 */
export async function consumeTotp(
  env: Bindings,
  userId: string,
  code: string,
  patch: { skipLogin?: boolean } = {},
): Promise<void> {
  const pw = await getPasswordIdentity(env, userId);
  const totp = pw?.data.totp;
  if (!pw || !totp?.enabled) {
    throw badRequest("La double authentification n'est pas active", 'totp_not_enabled');
  }
  const step = await verifyTotp(totp.secret, code, { lastStep: totp.lastStep });
  if (step === null) {
    if ((await verifyTotp(totp.secret, code)) !== null) throw totpReused();
    throw badRequest('Code invalide', 'invalid_totp');
  }
  // Écriture conditionnelle : le même code envoyé deux fois en même temps ne sert qu'une fois.
  const next = await encryptJson(env, identityContext(pw.identity), {
    ...pw.data,
    totp: { ...totp, ...patch, lastStep: step },
  } satisfies PasswordData);
  if (!(await replaceIdentityData(env.DB, pw.identity.id, pw.identity.data_enc, next))) {
    throw totpReused();
  }
}

/**
 * Définit un nouveau mot de passe (réinitialise le TOTP : le nouveau secret est à reconfigurer).
 * Crée l'identité `password` si le compte n'en avait pas.
 */
export async function setPassword(
  env: Bindings,
  userId: string,
  password: string,
  username?: string,
  opts: { keepTotp?: boolean } = {},
): Promise<void> {
  const existing = await getPasswordIdentity(env, userId);
  const hash = await hashPassword(password);
  if (existing) {
    const next: PasswordData = { hash };
    if (opts.keepTotp && existing.data.totp) next.totp = existing.data.totp;
    await savePasswordData(env, existing.identity, next);
    if (!opts.keepTotp) await removeAllTrustedDevices(env.DB, userId);
    return;
  }
  if (!username) throw conflict("Un nom d'utilisateur est requis", 'username_required');
  try {
    await insertIdentityStatement(env.DB, {
      userId,
      provider: 'password',
      subject: username,
      label: username,
      dataEnc: await encryptJson(env, identityContext({ user_id: userId, provider: 'password' }), {
        hash,
      } satisfies PasswordData),
    }).run();
  } catch (err) {
    if (isUniqueViolation(err))
      throw conflict("Ce nom d'utilisateur est déjà pris", 'username_taken');
    throw err;
  }
}
