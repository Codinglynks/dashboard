import {
  DEFAULT_HOME_PAGE,
  HOME_PAGES,
  ONBOARDING_STATUSES,
  ONBOARDING_STEPS,
  type HomePage,
  type OnboardingState,
  type OnboardingStep,
  type OnboardingStatus,
} from '@panel/shared';
import { nowIso } from './util';

/** Colonnes de `users` lues avec la session (voir `0005_onboarding.sql`). */
export interface OnboardingColumns {
  onboarding_status: string;
  onboarding_step: string | null;
  onboarding_skipped: string;
  onboarding_started_at: string | null;
  onboarding_completed_at: string | null;
  home_page: string;
}

export const ONBOARDING_SELECT =
  'u.onboarding_status, u.onboarding_step, u.onboarding_skipped, u.onboarding_started_at, u.onboarding_completed_at, u.home_page';

function parseSkipped(raw: string): OnboardingStep[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return ONBOARDING_STEPS.filter((s) => value.includes(s));
  } catch {
    return [];
  }
}

/** Lecture tolérante : une valeur inattendue en base ne casse pas la session. */
export function rowToOnboarding(row: OnboardingColumns): OnboardingState {
  const status = ONBOARDING_STATUSES.find((s) => s === row.onboarding_status) ?? 'idle';
  const step = ONBOARDING_STEPS.find((s) => s === row.onboarding_step) ?? null;
  return {
    status: status as OnboardingStatus,
    step,
    skipped: parseSkipped(row.onboarding_skipped),
    startedAt: row.onboarding_started_at,
    completedAt: row.onboarding_completed_at,
  };
}

export function rowToHomePage(row: Pick<OnboardingColumns, 'home_page'>): HomePage {
  return HOME_PAGES.find((p) => p === row.home_page) ?? DEFAULT_HOME_PAGE;
}

export async function getOnboarding(db: D1Database, userId: string): Promise<OnboardingState> {
  const row = await db
    .prepare(
      `SELECT onboarding_status, onboarding_step, onboarding_skipped, onboarding_started_at,
              onboarding_completed_at, home_page
         FROM users WHERE id = ?`,
    )
    .bind(userId)
    .first<OnboardingColumns>();
  return row
    ? rowToOnboarding(row)
    : { status: 'idle', step: null, skipped: [], startedAt: null, completedAt: null };
}

export async function saveOnboarding(
  db: D1Database,
  userId: string,
  state: OnboardingState,
): Promise<void> {
  await db
    .prepare(
      `UPDATE users SET onboarding_status = ?, onboarding_step = ?, onboarding_skipped = ?,
              onboarding_started_at = ?, onboarding_completed_at = ?, updated_at = ?
        WHERE id = ?`,
    )
    .bind(
      state.status,
      state.step,
      JSON.stringify(state.skipped),
      state.startedAt,
      state.completedAt,
      nowIso(),
      userId,
    )
    .run();
}
