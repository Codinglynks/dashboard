import { stepStatus } from '@panel/shared';
import type { OnboardingContext, OnboardingState, OnboardingStep, StepStatus } from '@panel/shared';

/** Récapitulatif de l'étape « Terminé » : ce qui est connecté et ce qui ne l'est pas. */
export interface RecapItem {
  step: OnboardingStep;
  label: string;
  status: StepStatus;
  /** Détail affiché à côté de la pastille. */
  detail?: string;
  /** Ancre des Paramètres pour terminer plus tard (absente si l'étape est faite). */
  settingsHash?: string;
}

export function buildRecap(
  state: Pick<OnboardingState, 'step' | 'skipped'>,
  ctx: OnboardingContext,
  visible: readonly OnboardingStep[],
): RecapItem[] {
  const status = (step: OnboardingStep) => stepStatus(step, state, ctx, visible);
  const items: RecapItem[] = [];
  if (visible.includes('ed')) {
    items.push({
      step: 'ed',
      label: 'École Directe',
      status: status('ed'),
      settingsHash: 'connexions',
    });
  }
  if (visible.includes('google')) {
    items.push({
      step: 'google',
      label: 'Google Agenda',
      status: ctx.googleCalendar ? 'done' : 'todo',
      settingsHash: 'connexions',
    });
    items.push({
      step: 'google',
      label: 'Gmail',
      status: ctx.googleGmail ? 'done' : 'todo',
      settingsHash: 'connexions',
    });
  }
  if (visible.includes('security')) {
    items.push({
      step: 'security',
      label: 'Double authentification',
      status: status('security'),
      settingsHash: 'securite',
    });
  }
  return items;
}
