import type { Bindings } from '../env';
import { decryptJson, encryptJson, randomToken, sha256Hex, timingSafeEqual } from '../lib/crypto';
import { nowSec } from '../lib/http';

export const OAUTH_STATE_TTL_SEC = 600;

export interface OAuthStateData {
  purpose: 'login' | 'link' | 'connect';
  userId: string | null;
  verifier: string;
  features: string[];
}

const stateContext = (hash: string) => `oauth-state:${hash}`;

/** Crée un `state` à usage unique lié au navigateur (cookie) ; retourne state + liaison navigateur. */
export async function createOAuthState(
  env: Bindings,
  data: OAuthStateData,
): Promise<{ state: string; binding: string }> {
  const state = randomToken(32);
  const binding = randomToken(32);
  const hash = await sha256Hex(state);
  const now = nowSec();
  await env.DB.prepare(
    `INSERT INTO oauth_states (state_hash, purpose, user_id, code_verifier_enc, features, browser_binding, created_at_ts, expires_at_ts)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      hash,
      data.purpose,
      data.userId,
      await encryptJson(env, stateContext(hash), { verifier: data.verifier }),
      JSON.stringify(data.features),
      await sha256Hex(binding),
      now,
      now + OAUTH_STATE_TTL_SEC,
    )
    .run();
  return { state, binding };
}

interface StateRow {
  purpose: 'login' | 'link' | 'connect';
  user_id: string | null;
  code_verifier_enc: string;
  features: string | null;
  browser_binding: string;
  expires_at_ts: number;
}

/** Consomme le `state` (suppression immédiate = pas de rejeu) puis vérifie la liaison navigateur. */
export async function consumeOAuthState(
  env: Bindings,
  state: string,
  binding: string | undefined,
): Promise<OAuthStateData | null> {
  const hash = await sha256Hex(state);
  const row = await env.DB.prepare('DELETE FROM oauth_states WHERE state_hash = ? RETURNING *')
    .bind(hash)
    .first<StateRow>();
  if (!row || row.expires_at_ts <= nowSec()) return null;
  if (!binding || !timingSafeEqual(row.browser_binding, await sha256Hex(binding))) return null;
  const { verifier } = await decryptJson<{ verifier: string }>(
    env,
    stateContext(hash),
    row.code_verifier_enc,
  );
  return {
    purpose: row.purpose,
    userId: row.user_id,
    verifier,
    features: row.features ? (JSON.parse(row.features) as string[]) : [],
  };
}
