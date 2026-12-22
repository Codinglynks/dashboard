import { decryptJson, encryptJson, randomToken, sha256Hex } from '../lib/crypto';
import { nowSec } from '../lib/http';
import type { Bindings } from '../env';

export type ChallengePurpose = 'login' | 'link' | 'register';

export const CHALLENGE_TTL_SEC = 300;
export const CHALLENGE_MAX_ATTEMPTS = 5;

interface ChallengeRow {
  id: string;
  kind: 'totp' | 'ecoledirecte';
  purpose: ChallengePurpose;
  user_id: string | null;
  data_enc: string | null;
  attempts: number;
  expires_at_ts: number;
}

const challengeContext = (id: string) => `challenge:${id}`;

export interface Challenge<T> {
  id: string;
  kind: 'totp' | 'ecoledirecte';
  purpose: ChallengePurpose;
  userId: string | null;
  data: T;
}

/** Crée une étape intermédiaire de connexion ; retourne le jeton à transmettre au client. */
export async function createChallenge(
  env: Bindings,
  input: {
    kind: 'totp' | 'ecoledirecte';
    purpose: ChallengePurpose;
    userId?: string | null;
    data?: unknown;
  },
): Promise<string> {
  const token = randomToken(32);
  const id = await sha256Hex(token);
  const now = nowSec();
  await env.DB.prepare(
    `INSERT INTO login_challenges (id, kind, purpose, user_id, data_enc, attempts, created_at_ts, expires_at_ts)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
  )
    .bind(
      id,
      input.kind,
      input.purpose,
      input.userId ?? null,
      input.data === undefined ? null : await encryptJson(env, challengeContext(id), input.data),
      now,
      now + CHALLENGE_TTL_SEC,
    )
    .run();
  return token;
}

export async function getChallenge<T = unknown>(
  env: Bindings,
  token: string,
  kind: 'totp' | 'ecoledirecte',
): Promise<Challenge<T> | null> {
  const id = await sha256Hex(token);
  const row = await env.DB.prepare('SELECT * FROM login_challenges WHERE id = ?')
    .bind(id)
    .first<ChallengeRow>();
  if (!row || row.kind !== kind) return null;
  if (row.expires_at_ts <= nowSec() || row.attempts >= CHALLENGE_MAX_ATTEMPTS) {
    await deleteChallenge(env, token);
    return null;
  }
  return {
    id,
    kind: row.kind,
    purpose: row.purpose,
    userId: row.user_id,
    data: (row.data_enc
      ? await decryptJson<T>(env, challengeContext(row.id), row.data_enc)
      : undefined) as T,
  };
}

/**
 * Réserve une tentative de code TOTP. Le compteur est incrémenté AVANT la vérification du code, dans la même
 * requête SQL que le contrôle du maximum : des essais envoyés en parallèle ne peuvent pas le dépasser.
 */
export async function claimTotpAttempt<T = unknown>(
  env: Bindings,
  token: string,
): Promise<Challenge<T | undefined> | null> {
  const row = await env.DB.prepare(
    `UPDATE login_challenges SET attempts = attempts + 1
      WHERE id = ? AND kind = 'totp' AND attempts < ? AND expires_at_ts > ? RETURNING *`,
  )
    .bind(await sha256Hex(token), CHALLENGE_MAX_ATTEMPTS, nowSec())
    .first<ChallengeRow>();
  if (!row) return null;
  return {
    id: row.id,
    kind: row.kind,
    purpose: row.purpose,
    userId: row.user_id,
    data: row.data_enc
      ? await decryptJson<T>(env, challengeContext(row.id), row.data_enc)
      : undefined,
  };
}

/** Supprime l'étape ; retourne false si une autre requête l'a déjà consommée. */
export async function deleteChallenge(env: Bindings, tokenOrId: string): Promise<boolean> {
  const id =
    tokenOrId.length === 64 && /^[0-9a-f]+$/.test(tokenOrId)
      ? tokenOrId
      : await sha256Hex(tokenOrId);
  const res = await env.DB.prepare('DELETE FROM login_challenges WHERE id = ?').bind(id).run();
  return (res.meta.changes ?? 0) === 1;
}
