import { APP_ATTESTATION_HEADER, TURNSTILE_HEADER } from '@panel/shared';
import type { Context, MiddlewareHandler } from 'hono';
import type { Bindings } from '../env';
import { randomToken, sha256Hex } from '../lib/crypto';
import { clientNetwork, forbidden, nowSec } from '../lib/http';
import { logEvent } from '../lib/logger';
import { enforceRateLimit, POLICIES } from '../lib/ratelimit';
import type { AppEnv } from '../types';

/**
 * Connexions et créations de compte réservées aux clients de Panel : un navigateur passe Turnstile, l'application Android
 * fait attester une clé par la puce du téléphone. Une preuve ne sert qu'une fois. Désactivé sans les deux clés Turnstile.
 */

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** Longueur maximale d'un jeton, selon Cloudflare. */
const TOKEN_MAX = 2048;
/** Le temps de créer la clé et d'envoyer la requête. */
const APP_CHALLENGE_TTL_SEC = 120;
/** Erreurs de configuration ou de Cloudflare : le visiteur n'y est pour rien. */
const NOT_THE_VISITOR = ['missing-input-secret', 'invalid-input-secret', 'internal-error'];

/** Clé publique de Turnstile ; null si la vérification n'est pas configurée. */
export function turnstileSiteKey(env: Bindings): string | null {
  return (env.TURNSTILE_SECRET_KEY?.trim() && env.TURNSTILE_SITE_KEY?.trim()) || null;
}

export async function createAppChallenge(c: Context<AppEnv>): Promise<string | null> {
  if (!turnstileSiteKey(c.env)) return null;
  const { limit, windowSec } = POLICIES.loginIp;
  await enforceRateLimit(c.env.DB, `app-challenge:ip:${clientNetwork(c)}`, limit, windowSec);
  const challenge = randomToken(32);
  await c.env.DB.prepare('INSERT INTO app_challenges (challenge_hash, expires_at_ts) VALUES (?, ?)')
    .bind(await sha256Hex(challenge), nowSec() + APP_CHALLENGE_TTL_SEC)
    .run();
  return challenge;
}

async function consumeAppChallenge(db: D1Database, challenge: string): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM app_challenges WHERE challenge_hash = ? AND expires_at_ts > ?')
    .bind(await sha256Hex(challenge), nowSec())
    .run();
  return res.meta.changes === 1;
}

/** Une panne du vérificateur ne ferme pas la connexion : les limites de tentatives restent. */
function unavailable(c: Context<AppEnv>, check: string, reason: string): void {
  logEvent(c, {
    level: 'error',
    category: 'auth',
    event: 'client_check_unavailable',
    detail: { check, reason },
  });
}

/** Rend la raison du refus, ou null si la preuve est acceptée. */
async function checkTurnstile(c: Context<AppEnv>, token: string): Promise<string | null> {
  if (!token) return 'missing';
  if (token.length > TOKEN_MAX) return 'too_long';
  let result: { success?: boolean; 'error-codes'?: string[] };
  try {
    const res = await fetch(SITEVERIFY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: c.env.TURNSTILE_SECRET_KEY?.trim(),
        response: token,
        remoteip: c.get('ip'),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    result = await res.json();
  } catch {
    unavailable(c, 'turnstile', 'unreachable');
    return null;
  }
  if (result.success === true) return null;
  const codes = result['error-codes'] ?? [];
  if (codes.some((code) => NOT_THE_VISITOR.includes(code))) {
    unavailable(c, 'turnstile', codes.join(','));
    return null;
  }
  return codes.join(',') || 'refused';
}

async function checkApp(c: Context<AppEnv>, header: string): Promise<string | null> {
  if (!header) return 'missing';
  const { DeviceRefused, RevocationUnavailable, verifyAppAttestation } = await import('./webauthn');
  try {
    await verifyAppAttestation(header.split(','), (challenge) =>
      consumeAppChallenge(c.env.DB, challenge),
    );
  } catch (err) {
    if (err instanceof DeviceRefused) return err.reason;
    if (!(err instanceof RevocationUnavailable)) throw err;
    unavailable(c, 'attestation', 'revocation_list');
  }
  return null;
}

export const requireOfficialClient: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!turnstileSiteKey(c.env)) return next();
  const attestation = c.req.header(APP_ATTESTATION_HEADER);
  // Un navigateur joint toujours l'un de ces en-têtes à un envoi ; l'application, jamais.
  const browser = Boolean(c.req.header('Origin') ?? c.req.header('Sec-Fetch-Site'));
  const app = attestation !== undefined || !browser;
  const reason = app
    ? await checkApp(c, attestation ?? '')
    : await checkTurnstile(c, c.req.header(TURNSTILE_HEADER) ?? '');
  if (reason === null) return next();
  logEvent(c, {
    level: 'warn',
    category: 'auth',
    event: 'client_check_failed',
    method: app ? 'attestation' : 'turnstile',
    detail: { reason },
  });
  throw forbidden(
    app
      ? 'L’application n’a pas pu être vérifiée sur cet appareil. Mettez-la à jour, ou connectez-vous sur le site.'
      : 'La vérification de sécurité n’a pas abouti. Rechargez la page et désactivez votre bloqueur de publicités, puis réessayez.',
    'client_check_failed',
  );
};
