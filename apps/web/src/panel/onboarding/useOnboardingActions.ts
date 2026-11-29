import { useCallback, useEffect, useRef } from 'react';
import { reduceOnboarding } from '@panel/shared';
import type { OnboardingAction, OnboardingState } from '@panel/shared';
import { api } from '../../api';
import { useSession } from '../../session';

/**
 * Envoie une action de l'assistant à l'API. L'état de la session est mis à jour tout de suite (même fonction
 * pure que l'API) puis remplacé par la réponse ; en cas d'erreur il revient à l'état précédent et l'erreur remonte.
 */
export function useOnboardingActions() {
  const { user, updateUser } = useSession();
  const stateRef = useRef<OnboardingState | null>(user?.onboarding ?? null);
  useEffect(() => {
    stateRef.current = user?.onboarding ?? null;
  }, [user?.onboarding]);

  return useCallback(
    async (action: OnboardingAction): Promise<OnboardingState> => {
      const previous = stateRef.current;
      if (!previous) throw new Error('Aucune session');
      const optimistic = reduceOnboarding(previous, action, new Date().toISOString());
      stateRef.current = optimistic;
      updateUser({ onboarding: optimistic });
      try {
        const saved = await api.patch<OnboardingState>('/api/onboarding', action);
        stateRef.current = saved;
        updateUser({ onboarding: saved });
        return saved;
      } catch (err) {
        stateRef.current = previous;
        updateUser({ onboarding: previous });
        throw err;
      }
    },
    [updateUser],
  );
}
