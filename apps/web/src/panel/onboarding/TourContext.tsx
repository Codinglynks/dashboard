import { createContext, useContext } from 'react';

/**
 * Visite guidée : l'assistant la lance (étape « Visite guidée ») et le garde `OnboardingGate` s'efface pendant
 * qu'elle tourne. Le fournisseur réel est ajouté avec le composant `Tour` ; par défaut, la visite est indisponible.
 */
export interface TourControl {
  /** La visite est en cours (l'assistant est masqué, les raccourcis clavier sont désactivés). */
  active: boolean;
  /** Lance la visite ; `onEnd` est appelé quand elle se termine (fin, Échap ou « Quitter »). */
  start: ((onEnd?: (completed: boolean) => void) => void) | null;
}

export const TourContext = createContext<TourControl>({ active: false, start: null });

export function useTour(): TourControl {
  return useContext(TourContext);
}
