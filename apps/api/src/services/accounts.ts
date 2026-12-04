import type { Role } from '@panel/shared';
import type { Bindings } from '../env';
import {
  getIdentity,
  getIdentityBySubject,
  insertIdentityStatement,
  insertUserStatement,
  isUniqueViolation,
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
import { conflict } from '../lib/http';

/** Contenu chiffré de l'identité `password`. */
export interface PasswordData {
  hash: string;
  totp?: { secret: string; enabled: boolean; lastStep?: number };
}

export async function readPasswordData(
  env: Bindings,
  identity: IdentityRow,
): Promise<PasswordData> {
  if (!identity.data_enc) throw new Error('Identité password sans données');
  return decryptJson<PasswordData>(env.ENCRYPTION_KEY, identity.data_enc);
}

export async function savePasswordData(
  env: Bindings,
  identityId: string,
  data: PasswordData,
): Promise<void> {
  await updateIdentityData(env.DB, identityId, await encryptJson(env.ENCRYPTION_KEY, data));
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
        dataEnc: await encryptJson(env.ENCRYPTION_KEY, data),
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
        dataEnc: await encryptJson(env.ENCRYPTION_KEY, input.data),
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
  return { userId: identity.user_id, identity, data, active: user?.active === 1 };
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
    await savePasswordData(env, existing.identity.id, next);
    return;
  }
  if (!username) throw conflict("Un nom d'utilisateur est requis", 'username_required');
  try {
    await insertIdentityStatement(env.DB, {
      userId,
      provider: 'password',
      subject: username,
      label: username,
      dataEnc: await encryptJson(env.ENCRYPTION_KEY, { hash } satisfies PasswordData),
    }).run();
  } catch (err) {
    if (isUniqueViolation(err))
      throw conflict("Ce nom d'utilisateur est déjà pris", 'username_taken');
    throw err;
  }
}
