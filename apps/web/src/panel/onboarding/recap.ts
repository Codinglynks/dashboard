import { stepStatus } from '@panel/shared';
import type { SettingsSectionId } from '../settings/sections';
import { schoolStepTitle } from './labels';
import type { OnboardingContext, OnboardingState, OnboardingStep, StepStatus } from '@panel/shared';

/** Récapitulatif de l'étape « Terminé » : ce qui est connecté et ce qui ne l'est pas. */
export interface RecapItem {
  step: OnboardingStep;
  label: string;
  status: StepStatus;
  /** Détail affiché à côté de la pastille. */
  detail?: string;
  /** Sous-page des Paramètres pour terminer plus tard (absente si l'étape est faite). */
  settingsSection?: SettingsSectionId;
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
      label: ctx.edLinked ? 'École Directe' : ctx.pronoteLinked ? 'Pronote' : schoolStepTitle(ctx),
      status: status('ed'),
      settingsSection: 'connexions',
    });
  }
  if (visible.includes('google')) {
    items.push({
      step: 'google',
      label: 'Google Agenda',
      status: ctx.googleCalendar ? 'done' : 'todo',
      settingsSection: 'connexions',
    });
    if (ctx.googleGmailEnabled !== false)
      items.push({
        step: 'google',
        label: 'Gmail',
        status: ctx.googleGmail ? 'done' : 'todo',
        settingsSection: 'connexions',
      });
  }
  return items;
}
