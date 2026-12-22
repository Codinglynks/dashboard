import { PRIVACY_POLICY_VERSION } from '@panel/shared';
import type { Bindings } from '../env';
import {
  countUsers,
  identityContext,
  insertIdentityStatement,
  isUniqueViolation,
} from '../db/users';
import {
  encryptJson,
  hashPassword,
  randomBytes,
  randomId,
  sha256Hex,
  timingSafeEqual,
} from '../lib/crypto';
import { conflict, forbidden, nowIso, nowSec } from '../lib/http';
import { base32Encode } from '../lib/totp';
import type { PasswordData } from './accounts';

export const BOOTSTRAP_TTL_SEC = 3600;
export const BOOTSTRAP_MAX_ATTEMPTS = 10;

interface BootstrapRow {
  id: string;
  code_hash: string;
  expires_at_ts: number;
  used_at_ts: number | null;
  attempts: number;
}

function formatCode(): string {
  const raw = base32Encode(randomBytes(8)).slice(0, 12); // 12 caractères base32 ≈ 60 bits
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

/**
 * Tant qu'aucun compte n'existe, garantit qu'un code d'amorçage valide existe.
 * Le code en clair est écrit UNIQUEMENT dans les logs du Worker (wrangler tail / dashboard
 * Cloudflare), jamais en base (seul son hash l'est) ni dans la table `logs`.
 */
export async function ensureBootstrapCode(env: Bindings): Promise<boolean> {
  if ((await countUsers(env.DB)) > 0) return false;
  const now = nowSec();
  const active = await env.DB.prepare(
    'SELECT id FROM bootstrap_codes WHERE used_at_ts IS NULL AND expires_at_ts > ? AND attempts < ? LIMIT 1',
  )
    .bind(now, BOOTSTRAP_MAX_ATTEMPTS)
    .first();
  if (active) return true;
  const code = formatCode();
  await env.DB.prepare(
    'INSERT INTO bootstrap_codes (id, code_hash, created_at_ts, expires_at_ts) VALUES (?, ?, ?, ?)',
  )
    .bind(randomId(), await sha256Hex(normalizeCode(code)), now, now + BOOTSTRAP_TTL_SEC)
    .run();
  console.info(
    `[BOOTSTRAP] Code d'accès du premier administrateur : ${code} (valable ${BOOTSTRAP_TTL_SEC / 60} min)`,
  );
  return true;
}

/** Vérifie le code puis crée le premier admin ; atomique vis-à-vis d'une course (un seul gagnant). */
export async function claimBootstrap(
  env: Bindings,
  input: { code: string; username: string; password: string; displayName: string },
): Promise<string> {
  const now = nowSec();
  const rows = await env.DB.prepare(
    'SELECT * FROM bootstrap_codes WHERE used_at_ts IS NULL AND expires_at_ts > ? AND attempts < ?',
  )
    .bind(now, BOOTSTRAP_MAX_ATTEMPTS)
    .all<BootstrapRow>();
  const hash = await sha256Hex(normalizeCode(input.code));
  const match = rows.results.find((r) => timingSafeEqual(r.code_hash, hash));
  if (!match) {
    await env.DB.prepare(
      'UPDATE bootstrap_codes SET attempts = attempts + 1 WHERE used_at_ts IS NULL AND expires_at_ts > ?',
    )
      .bind(now)
      .run();
    throw forbidden("Code d'accès invalide ou expiré", 'invalid_bootstrap_code');
  }

  const userId = randomId();
  const stamp = nowIso();
  // Insertion conditionnelle : ne réussit que si aucun utilisateur n'existe encore.
  const inserted = await env.DB.prepare(
    `INSERT INTO users (id, display_name, role, active, created_at, updated_at, onboarding_status, onboarding_started_at, privacy_accepted_at, privacy_version)
     SELECT ?, ?, 'admin', 1, ?, ?, 'pending', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)`,
  )
    .bind(userId, input.displayName, stamp, stamp, stamp, stamp, PRIVACY_POLICY_VERSION)
    .run();
  if ((inserted.meta.changes ?? 0) !== 1) {
    throw conflict("L'instance est déjà initialisée", 'already_initialized');
  }
  const data: PasswordData = { hash: await hashPassword(input.password) };
  try {
    await insertIdentityStatement(env.DB, {
      userId,
      provider: 'password',
      subject: input.username,
      label: input.username,
      dataEnc: await encryptJson(
        env,
        identityContext({ user_id: userId, provider: 'password' }),
        data,
      ),
    }).run();
  } catch (err) {
    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
    if (isUniqueViolation(err)) throw conflict("Nom d'utilisateur déjà pris", 'username_taken');
    throw err;
  }
  await env.DB.prepare('UPDATE bootstrap_codes SET used_at_ts = ? WHERE id = ?')
    .bind(now, match.id)
    .run();
  return userId;
}
