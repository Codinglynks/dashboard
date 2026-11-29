import { useCallback, useMemo } from 'react';
import type { AccountInfo, OnboardingContext } from '@panel/shared';
import { api } from '../../api';
import { useIntegrations } from '../AppShell';
import { useLoad } from '../ui';

/**
 * Ce que l'assistant sait du compte : statuts École Directe et Google (déjà chargés par `AppShell`) et
 * `GET /api/account` (mot de passe, TOTP). Sert à retirer les étapes sans objet et à détecter les étapes faites.
 */
export function useOnboardingContext() {
  const { config, ed, google } = useIntegrations();
  const account = useLoad(() => api.get<AccountInfo>('/api/account'));
  const reloadAccount = account.reload;

  const ctx = useMemo<OnboardingContext>(
    () => ({
      edServerEnabled: config.edServerEnabled,
      edLinked: Boolean(ed?.linked),
      googleEnabled: Boolean(google?.enabled),
      googleCalendar: Boolean(google?.enabled && google.features.calendar),
      googleGmail: Boolean(google?.enabled && google.features.gmail),
      hasPassword: Boolean(account.data?.hasPassword),
      totpEnabled: Boolean(account.data?.totpEnabled),
    }),
    [config.edServerEnabled, ed?.linked, google, account.data],
  );

  return {
    ctx,
    account: account.data,
    /** Vrai tant que le compte n'a pas été lu une première fois (la liste des étapes dépend de lui). */
    loading: account.loading && !account.data && !account.error,
    reloadAccount: useCallback(() => void reloadAccount(), [reloadAccount]),
  };
}
