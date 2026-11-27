import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { getIp, nowIso } from './http';

export type LogLevel = 'info' | 'warn' | 'error';
export type LogCategory = 'auth' | 'sync' | 'server' | 'admin';

export interface LogEntry {
  level: LogLevel;
  category: LogCategory;
  /** Identifiant d'événement stable, ex. `login_failed`, `sync_error`. */
  event: string;
  userId?: string | null;
  method?: string | null;
  ip?: string | null;
  detail?: Record<string, unknown>;
}

/**
 * Noms de champs dont la valeur n'est JAMAIS journalisée : mots de passe, jetons,
 * secrets, réponses au QCM, contenu de mails, e-mails...
 */
const SENSITIVE_KEY =
  /(pass(word)?|token|secret|authorization|cookie|answer|reponse|mdp|motdepasse|verifier|^code$|^state$|^cn$|^cv$|body|content|subject|snippet|email|identifiant|username)/i;

const MAX_DETAIL_LENGTH = 1500;

export function sanitize(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth > 3) return '[tronqué]';
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => sanitize(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) ? '[masqué]' : sanitize(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

export async function writeLog(db: D1Database, entry: LogEntry): Promise<void> {
  try {
    let detail: string | null = null;
    if (entry.detail) {
      detail = JSON.stringify(sanitize(entry.detail));
      if (detail.length > MAX_DETAIL_LENGTH) detail = detail.slice(0, MAX_DETAIL_LENGTH);
    }
    await db
      .prepare(
        'INSERT INTO logs (created_at, level, category, event, user_id, method, ip, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        nowIso(),
        entry.level,
        entry.category,
        entry.event,
        entry.userId ?? null,
        entry.method ?? null,
        entry.ip ?? null,
        detail,
      )
      .run();
  } catch (err) {
    // Le logging ne doit jamais casser une requête.
    console.error('log_write_failed', err instanceof Error ? err.name : 'unknown');
  }
}

/** Journalise dans D1 sans bloquer la réponse (waitUntil). */
export function logEvent(c: Context<AppEnv>, entry: LogEntry): Promise<void> | void {
  const full: LogEntry = { ip: getIp(c), ...entry };
  const p = writeLog(c.env.DB, full);
  try {
    c.executionCtx.waitUntil(p);
  } catch {
    return p;
  }
}

export function errorSummary(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    return { name: err.name, message: err.message.slice(0, 200) };
  }
  return { name: 'unknown' };
}
