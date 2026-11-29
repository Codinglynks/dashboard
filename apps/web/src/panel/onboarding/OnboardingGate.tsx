import type { ReactNode } from 'react';
import { useIntegrations } from '../AppShell';
import { OnboardingWizard } from './OnboardingWizard';
import { useTour } from './TourContext';

/**
 * Porte de l'assistant : tant que l'état de la session est « en cours », la page plein écran remplace la coquille
 * de l'application (pas de route dédiée : reprise après rechargement et retour de Google sans rien de plus).
 * Pendant la visite guidée, l'assistant s'efface et la vraie interface s'affiche.
 */
export function OnboardingGate({ children }: { children: ReactNode }) {
  const { user } = useIntegrations();
  const tour = useTour();
  if (user.onboarding.status === 'pending' && !tour.active) return <OnboardingWizard />;
  return <>{children}</>;
}
