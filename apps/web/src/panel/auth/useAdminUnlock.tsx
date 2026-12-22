/**
 * Verrou du panel Admin : `requestUnlock()` ouvre la fenêtre du code TOTP et se résout à true une fois le code
 * accepté, à false si elle est fermée. Le déverrouillage suit la session (voir session.tsx).
 */
import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../../api';
import { useSession } from '../../session';
import { TotpCodePopUp } from './TotpPopUp';

export function useAdminUnlock(): {
  unlocked: boolean;
  requestUnlock: () => Promise<boolean>;
  unlockPopUp: ReactNode;
} {
  const { user, updateUser } = useSession();
  const [request, setRequest] = useState<{ resolve: (unlocked: boolean) => void } | null>(null);

  const requestUnlock = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        setRequest((previous) => {
          previous?.resolve(false);
          return { resolve };
        });
      }),
    [],
  );

  const settle = (unlocked: boolean) => {
    request?.resolve(unlocked);
    setRequest(null);
  };

  return {
    unlocked: (user?.adminUnlockSeconds ?? 0) > 0,
    requestUnlock,
    unlockPopUp: request && (
      <TotpCodePopUp
        onClose={() => settle(false)}
        onSubmit={async (code) => {
          const res = await api.post<{ adminUnlockSeconds: number }>('/api/admin/unlock', { code });
          updateUser({ adminUnlockSeconds: res.adminUnlockSeconds });
          settle(true);
        }}
      />
    ),
  };
}
