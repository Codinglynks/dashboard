import type { Context } from 'hono';
import type { AppEnv } from '../types';

/** Reçoit une tâche à terminer après la réponse. */
export type Background = (task: Promise<unknown>) => Promise<void>;

/** Termine une tâche après la réponse (waitUntil), ou l'attend hors Worker (tests). */
export async function inBackground(c: Context<AppEnv>, task: Promise<unknown>): Promise<void> {
  const settled = task.catch(() => undefined);
  try {
    c.executionCtx.waitUntil(settled);
  } catch {
    await settled;
  }
}
