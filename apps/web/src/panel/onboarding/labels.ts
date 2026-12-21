import type { OnboardingContext, OnboardingStep } from '@panel/shared';

/** Titre de chaque étape (titre de page `h1`, annonce `aria-live`, liste de progression). */
export const STEP_TITLE: Record<OnboardingStep, string> = {
  welcome: 'Bienvenue',
  ed: 'École Directe',
  google: 'Google',
  preferences: 'Préférences',
  tour: 'Visite guidée',
  done: 'Terminé',
};

/** Titre de l'étape scolaire : les services proposés par l'instance (ou déjà liés). */
export function schoolStepTitle(ctx: OnboardingContext): string {
  const ed = ctx.edServerEnabled || ctx.edLinked;
  const pronote = Boolean(ctx.pronoteEnabled || ctx.pronoteLinked);
  if (ed && pronote) return 'École Directe ou Pronote';
  return pronote ? 'Pronote' : 'École Directe';
}

export function stepTitle(step: OnboardingStep, ctx: OnboardingContext): string {
  return step === 'ed' ? schoolStepTitle(ctx) : STEP_TITLE[step];
}

export const STATUS_LABEL = {
  done: 'faite',
  partial: 'à moitié faite',
  skipped: 'passée',
  todo: 'à faire',
} as const;
