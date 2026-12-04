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
  const now = nowSec();
  await env.DB.prepare(
    `INSERT INTO login_challenges (id, kind, purpose, user_id, data_enc, attempts, created_at_ts, expires_at_ts)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
  )
    .bind(
      await sha256Hex(token),
      input.kind,
      input.purpose,
      input.userId ?? null,
      input.data === undefined ? null : await encryptJson(env.ENCRYPTION_KEY, input.data),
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
    data: (row.data_enc ? await decryptJson<T>(env.ENCRYPTION_KEY, row.data_enc) : undefined) as T,
  };
}

/** Compte une tentative ratée ; supprime l'étape au-delà du maximum. */
export async function failChallengeAttempt(env: Bindings, challengeId: string): Promise<void> {
  const row = await env.DB.prepare(
    'UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ? RETURNING attempts',
  )
    .bind(challengeId)
    .first<{ attempts: number }>();
  if (row && row.attempts >= CHALLENGE_MAX_ATTEMPTS) {
    await env.DB.prepare('DELETE FROM login_challenges WHERE id = ?').bind(challengeId).run();
  }
}

export async function deleteChallenge(env: Bindings, tokenOrId: string): Promise<void> {
  const id =
    tokenOrId.length === 64 && /^[0-9a-f]+$/.test(tokenOrId)
      ? tokenOrId
      : await sha256Hex(tokenOrId);
  await env.DB.prepare('DELETE FROM login_challenges WHERE id = ?').bind(id).run();
}
