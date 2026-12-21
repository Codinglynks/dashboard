import { useMemo } from 'react';
import type { OnboardingContext } from '@panel/shared';
import { useIntegrations } from '../AppShell';

/**
 * Ce que l'assistant sait du compte : statuts École Directe et Google (déjà chargés par `AppShell`).
 * Sert à retirer les étapes sans objet et à détecter les étapes faites.
 */
export function useOnboardingContext() {
  const { config, edAccount: ed, google } = useIntegrations();
  return useMemo<OnboardingContext>(
    () => ({
      edServerEnabled: config.edServerEnabled,
      edLinked: Boolean(ed?.linked),
      googleEnabled: Boolean(google?.enabled),
      googleCalendar: Boolean(google?.enabled && google.features.calendar),
      googleGmail: Boolean(google?.enabled && google.features.gmail),
      googleGmailEnabled: Boolean(google?.enabled && google.gmailEnabled),
    }),
    [config.edServerEnabled, ed?.linked, google],
  );
}
