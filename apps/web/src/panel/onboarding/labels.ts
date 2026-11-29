import type { OnboardingStep } from '@panel/shared';

/** Titre de chaque étape (titre de page `h1`, annonce `aria-live`, liste de progression). */
export const STEP_TITLE: Record<OnboardingStep, string> = {
  welcome: 'Bienvenue',
  ed: 'École Directe',
  google: 'Google',
  preferences: 'Préférences',
  security: 'Sécurité',
  tour: 'Visite guidée',
  done: 'Terminé',
};

export const STATUS_LABEL = {
  done: 'faite',
  partial: 'à moitié faite',
  skipped: 'passée',
  todo: 'à faire',
} as const;
